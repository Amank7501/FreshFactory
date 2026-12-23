import { createHmac, randomUUID } from 'node:crypto';
import request from 'supertest';
import { afterAll, afterEach, beforeAll, expect, it, vi } from 'vitest';
import { openShop, type Shop } from './shop.js';
import { startTestApp, type TestApp } from './support.js';

const KEY_SECRET = 'fake-key-secret';
const WEBHOOK_SECRET = 'fake-webhook-secret';

/** Stands in for Razorpay's server. Nothing leaves this computer. */
const razorpay = {
  payments: new Map<string, object[]>(),
  calls: [] as { method: string; path: string; headers: Record<string, string>; body: unknown }[],
};
let t: TestApp;
let shop: Shop;

beforeAll(async () => {
  vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
    const { pathname, origin } = new URL(url);
    if (origin !== 'https://api.razorpay.com') throw new Error(`Unexpected request to ${origin}`);
    const body = init.body ? JSON.parse(init.body as string) : null;
    const headers = init.headers as Record<string, string>;
    razorpay.calls.push({ method: init.method!, path: pathname, headers, body });
    if (pathname === '/v1/orders') return Response.json({ id: `order_${randomUUID()}` });
    if (pathname.endsWith('/refund')) {
      return Response.json({ id: `rfnd_${randomUUID()}`, status: 'processed' });
    }
    const orderId = pathname.split('/')[3]!;
    return Response.json({ items: razorpay.payments.get(orderId) ?? [] });
  });
  t = await startTestApp({
    PAYMENT_PROVIDER: 'razorpay',
    RAZORPAY_KEY_ID: 'rzp_test_fake',
    RAZORPAY_KEY_SECRET: KEY_SECRET,
    RAZORPAY_WEBHOOK_SECRET: WEBHOOK_SECRET,
  });
  shop = await openShop(t);
});
afterEach(() => t.setTime(null));
afterAll(async () => {
  vi.unstubAllGlobals();
  await t.app.close();
});

const sign = (content: string, secret: string) =>
  createHmac('sha256', secret).update(content).digest('hex');

async function startedOrder() {
  const { browser, order } = await shop.placeOrder(await shop.createStock());
  const { body } = await browser.post(`/orders/${order.id}/payment`);
  return { browser, order, start: body, gatewayOrderId: body.gatewayOrderId as string };
}
const capture = (gatewayOrderId: string) => {
  const id = `pay_${randomUUID()}`;
  razorpay.payments.set(gatewayOrderId, [
    { id, status: 'captured', amount: 7000, currency: 'INR' },
  ]);
  return id;
};
function sendEvent(content: object, options: { secret?: string; id?: string } = {}) {
  const text = JSON.stringify(content);
  return request(t.app.getHttpServer())
    .post('/api/v1/webhooks/razorpay')
    .set('content-type', 'application/json')
    .set('x-razorpay-event-id', options.id ?? randomUUID())
    .set('x-razorpay-signature', sign(text, options.secret ?? WEBHOOK_SECRET))
    .send(text);
}
const captured = (gatewayOrderId: string, id: string) => ({
  event: 'payment.captured',
  payload: { payment: { entity: { id, order_id: gatewayOrderId, email: 'private@example.com' } } },
});

it('gives the browser only public details and reuses the payment on a retry', async () => {
  const { browser, order, start } = await startedOrder();
  expect(start).toMatchObject({ provider: 'razorpay', keyId: 'rzp_test_fake', amountPaise: 7000 });
  expect(start.secondsLeft).toBeGreaterThan(850);
  expect(JSON.stringify(start)).not.toContain(KEY_SECRET);
  expect((await browser.post(`/orders/${order.id}/payment`)).body.gatewayOrderId).toBe(
    start.gatewayOrderId,
  );
  const test = await browser.post(`/orders/${order.id}/payment/test`, { outcome: 'success' });
  expect(test.status).toBe(404);
});

it('checks the signature of a browser result and still asks Razorpay', async () => {
  const { browser, order, gatewayOrderId } = await startedOrder();
  const verify = (paymentId: string, secret: string) =>
    browser.post(`/orders/${order.id}/payment/verify`, {
      result: { paymentId, signature: sign(`${gatewayOrderId}|${paymentId}`, secret) },
    });
  expect((await verify('pay_fake', 'wrong')).status).toBe(400);
  // Correctly signed, but Razorpay has no such payment yet.
  expect((await verify('pay_early', KEY_SECRET)).body.status).toBe('AWAITING_PAYMENT');
  const id = capture(gatewayOrderId);
  expect((await verify(id, KEY_SECRET)).body.status).toBe('CONFIRMED');
});

it('accepts genuine messages once, in any order, and refuses forged ones', async () => {
  const { browser, order, gatewayOrderId } = await startedOrder();
  const id = capture(gatewayOrderId);
  const event = captured(gatewayOrderId, id);
  const status = async () => (await browser.get(`/orders/${order.id}`)).body.status;

  expect((await sendEvent(event, { secret: 'guess' })).status).toBe(401);
  const unsigned = await request(t.app.getHttpServer())
    .post('/api/v1/webhooks/razorpay')
    .send(event);
  expect(unsigned.status).toBe(401);
  expect(await status()).toBe('AWAITING_PAYMENT');

  const eventId = randomUUID();
  const results = await Promise.all([
    sendEvent(event, { id: eventId }),
    sendEvent(event, { id: eventId }),
    sendEvent(event),
    sendEvent({ event: 'order.paid', payload: { order: { entity: { id: gatewayOrderId } } } }),
  ]);
  expect(results.map((r) => r.status)).toEqual([200, 200, 200, 200]);
  expect(await status()).toBe('CONFIRMED');
  // An old "failed" message arriving last changes nothing.
  await sendEvent({ ...event, event: 'payment.failed' });
  expect(await status()).toBe('CONFIRMED');
  expect(await shop.ledger(order.id)).toHaveLength(2);
  expect(await t.prisma.paymentEvent.count({ where: { id: eventId } })).toBe(1);
  expect(JSON.stringify(await t.prisma.paymentEvent.findMany())).not.toContain('private@');
});

it('does not trust the content of a message, only what Razorpay then confirms', async () => {
  const { browser, order, gatewayOrderId } = await startedOrder();
  expect((await sendEvent(captured(gatewayOrderId, 'pay_none'))).status).toBe(200);
  expect((await browser.get(`/orders/${order.id}`)).body.status).toBe('AWAITING_PAYMENT');
  expect((await sendEvent({ event: 'account.updated', payload: {} })).status).toBe(200);
  expect((await sendEvent({ anything: true })).status).toBe(200);
});

it('returns money with a repeat-safe key', async () => {
  const { browser, order, gatewayOrderId } = await startedOrder();
  const id = capture(gatewayOrderId);
  await sendEvent(captured(gatewayOrderId, id));
  await browser.post(`/orders/${order.id}/cancel`);
  await shop.runJobs();
  await shop.runJobs();
  const refunds = razorpay.calls.filter((c) => c.path === `/v1/payments/${id}/refund`);
  expect(refunds).toHaveLength(1);
  expect(refunds[0]).toMatchObject({ method: 'POST', body: { amount: 7000 } });
  expect(refunds[0]!.headers['x-refund-idempotency']).toMatch(/^[\w-]{10,}$/);
  expect((await browser.get(`/orders/${order.id}`)).body.refunds[0].status).toBe('COMPLETED');
});
