import { randomUUID } from 'node:crypto';
import { addDays, businessDate, type Order } from '@freshfactory/contracts';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { PAYMENT_GATEWAY, type PaymentGateway } from '../src/payments/gateway.js';
import { openShop, type Shop } from './shop.js';
import { startTestApp, type Browser, type TestApp } from './support.js';

let t: TestApp;
let shop: Shop;
let ops: Browser;
let support: Browser;

beforeAll(async () => {
  t = await startTestApp();
  shop = await openShop(t);
  ops = (await t.signInStaff('OPERATIONS_MANAGER')).browser;
  support = (await t.signInStaff('SUPPORT')).browser;
});
afterEach(() => {
  t.setTime(null);
  vi.restoreAllMocks();
});
afterAll(() => t.app.close());

type Stock = Awaited<ReturnType<Shop['createStock']>>;
const paidOrder = async (stock: Stock) => {
  const placed = await shop.placeOrder(stock);
  await shop.pay(placed.browser, placed.order.id);
  return placed;
};
const move = (browser: Browser, ids: string[], from: string, to: string, reason?: string) =>
  browser.post('/admin/orders/status', { orderIds: ids, from, to, reason });
const deliver = async (order: Order) => {
  t.setTime(`${order.date}T06:00:00Z`);
  await shop.fillOrder(order.id);
  await move(ops, [order.id], 'CONFIRMED', 'PREPARING');
  await move(ops, [order.id], 'PREPARING', 'PACKED');
  await move(ops, [order.id], 'PACKED', 'DELIVERED');
};
const askRefund = (order: Order, amountPaise: number, browser = support) =>
  browser.post(`/admin/orders/${order.id}/refund-requests`, { amountPaise, reason: 'One damaged' });

describe('preparing orders', () => {
  it('moves one step at a time and shows the customer each step', async () => {
    const { browser, order, email } = await paidOrder(await shop.createStock());
    const early = await move(ops, [order.id], 'CONFIRMED', 'PREPARING');
    expect(early.body).toMatchObject({
      changed: 0,
      problems: [{ number: order.number, message: 'Preparation starts after the cutoff.' }],
    });
    t.setTime(order.cutoffAt);
    expect((await move(ops, [order.id], 'CONFIRMED', 'PACKED')).status).toBe(422);
    expect((await move(ops, [order.id], 'CONFIRMED', 'PREPARING')).body.changed).toBe(1);
    expect((await browser.post(`/orders/${order.id}/cancel`)).status).toBe(409);
    const noPacks = await move(ops, [order.id], 'PREPARING', 'PACKED');
    expect(noPacks.body.problems[0].message).toContain('2 of its packs have no batch');
    await shop.fillOrder(order.id);
    expect((await move(ops, [order.id], 'PREPARING', 'PACKED')).body.changed).toBe(1);
    const tooSoon = await move(ops, [order.id], 'PACKED', 'DELIVERED');
    expect(tooSoon.body.problems[0].message).toBe('It is not the delivery date yet.');
    t.setTime(`${order.date}T02:00:00Z`);
    expect((await move(ops, [order.id], 'PACKED', 'DELIVERED')).body.changed).toBe(1);

    const { body } = await browser.get(`/orders/${order.id}`);
    expect(body).toMatchObject({ status: 'DELIVERED', canCancel: false });
    expect(body.events.map((e: { type: string }) => e.type)).toEqual([
      'PLACED',
      'CONFIRMED',
      'PREPARING',
      'PACKED',
      'DELIVERED',
    ]);
    await shop.runJobs();
    expect(t.lastEmail(email).subject).toBe(`Order ${order.number} was delivered`);
    const cancel = await shop.owner.post(`/admin/orders/${order.id}/cancel`, {
      reason: 'Too late',
    });
    expect(cancel.status).toBe(409);
  });

  it('undoes a step only with a reason, which stays internal', async () => {
    const { browser, order } = await paidOrder(await shop.createStock());
    await deliver(order);
    expect((await move(ops, [order.id], 'DELIVERED', 'PACKED')).status).toBe(422);
    const undo = await move(ops, [order.id], 'DELIVERED', 'PACKED', 'Wrong order chosen');
    expect(undo.body.changed).toBe(1);
    const seen = await browser.get(`/orders/${order.id}`);
    expect(seen.body.status).toBe('PACKED');
    expect(seen.text).not.toContain('Wrong order');
    const audit = (await shop.owner.get('/audit-events')).body.items[0];
    expect(audit).toMatchObject({
      action: 'order.status_changed',
      reason: 'Wrong order chosen',
      before: { orderStatus: 'DELIVERED' },
      after: { orderStatus: 'PACKED' },
    });
  });

  it('moves each order once when two people act together, and keeps the rest', async () => {
    const stock = await shop.createStock();
    const first = await paidOrder(stock);
    const second = await paidOrder(stock);
    const unpaid = await shop.placeOrder(stock);
    t.setTime(first.order.cutoffAt);
    const ids = [first.order.id, second.order.id, unpaid.order.id];
    const results = await Promise.all([
      move(ops, ids, 'CONFIRMED', 'PREPARING'),
      move(shop.owner, ids, 'CONFIRMED', 'PREPARING'),
    ]);
    expect(results.reduce((sum, r) => sum + r.body.changed, 0)).toBe(2);
    const messages = results.flatMap((r) => r.body.problems).map((p) => p.message);
    expect(messages.sort()).toEqual([
      'It is now awaiting payment.',
      'It is now awaiting payment.',
      'It is now preparing.',
      'It is now preparing.',
    ]);
  });

  it('adds up what to pack, and still holds the place of a packed order', async () => {
    const stock = await shop.createStock({ capacity: 2 });
    const first = await paidOrder(stock);
    const second = await paidOrder(stock);
    const slotOf = async () => {
      const { body } = await support.get(`/admin/preparation?date=${shop.date}`);
      return body.slots.find((s: { slotId: string }) => s.slotId === stock.slotId);
    };
    expect(await slotOf()).toMatchObject({ isFinal: false, orders: 2, items: [{ total: 4 }] });
    t.setTime(first.order.cutoffAt);
    await move(ops, [first.order.id, second.order.id], 'CONFIRMED', 'PREPARING');
    await shop.fillOrder(first.order.id);
    await move(ops, [first.order.id], 'PREPARING', 'PACKED');
    expect(await slotOf()).toMatchObject({
      isFinal: true,
      items: [{ size: 500, total: 4, left: 2 }],
    });
    t.setTime(null);
    const third = await t.readyCustomer(stock.pincode);
    const refused = await third.browser.post('/orders', shop.orderBody(stock, third.addressId));
    expect(refused.body.error.message).toContain('now full');
  });

  it('finds orders by filter, customer and phone number', async () => {
    const stock = await shop.createStock();
    const { order, email } = await paidOrder(stock);
    const find = async (query: string) =>
      (await support.get(`/admin/orders?${query}`)).body.items.map((o: Order) => o.id);
    expect(await find(`search=${email.slice(0, 20)}`)).toEqual([order.id]);
    expect(await find(`slotId=${stock.slotId}&date=${shop.date}&status=CONFIRMED`)).toEqual([
      order.id,
    ]);
    expect(await find(`zoneId=${stock.zone.id}&status=PACKED`)).toEqual([]);
    expect(await find(`zoneId=${stock.zone.id}&date=${addDays(shop.date, 1)}`)).toEqual([]);
    expect(
      await find(`zoneId=${stock.zone.id}&search=${encodeURIComponent('98765 43210')}`),
    ).toEqual([order.id]);
    expect((await support.get('/admin/orders?status=NOPE')).status).toBe(422);

    const [found] = (await support.get(`/admin/customers?search=${email}`)).body.items;
    expect(found).toMatchObject({ email, orders: 1, phone: '+919876543210' });
    expect((await support.get(`/admin/customers/${found.id}`)).body).toMatchObject({
      addresses: [{ line1: '4B Lake View' }],
      recentOrders: [{ id: order.id }],
    });
  });
});

describe('partial refunds', () => {
  it('sends money only after an Owner/Admin approves', async () => {
    const { browser, order } = await paidOrder(await shop.createStock());
    const request = await askRefund(order, 2000);
    expect(request.status).toBe(201);
    expect((await askRefund(order, 100)).status).toBe(409);
    await shop.runJobs();
    expect((await browser.get(`/orders/${order.id}`)).body.refunds).toEqual([]);
    const path = `/admin/refund-requests/${request.body.id}`;
    expect((await support.post(`${path}/approve`)).status).toBe(403);
    expect((await ops.post(`${path}/approve`)).status).toBe(403);
    expect((await shop.owner.post(`${path}/approve`)).body.status).toBe('APPROVED');
    expect((await shop.owner.post(`${path}/approve`)).status).toBe(409);
    await shop.runJobs();

    const { body } = await browser.get(`/orders/${order.id}`);
    expect(body).toMatchObject({
      status: 'CONFIRMED',
      refunds: [{ amountPaise: 2000, status: 'COMPLETED' }],
    });
    expect(await shop.ledger(order.id)).toEqual([
      ['PAYMENT', 7000],
      ['ORDER', -7000],
      ['ORDER_REVERSAL', 2000],
      ['REFUND', -2000],
    ]);
    const seen = await shop.owner.get(`/admin/orders/${order.id}`);
    expect(seen.body).toMatchObject({ refundablePaise: 5000, pendingRefundRequest: null });
    expect((await askRefund(order, 5001)).body.error.message).toContain('Only ₹50');
  });

  it('declines without moving money', async () => {
    const { order } = await paidOrder(await shop.createStock());
    const { body } = await askRefund(order, 2000);
    const path = `/admin/refund-requests/${body.id}/decline`;
    expect((await shop.owner.post(path)).status).toBe(422);
    const declined = await shop.owner.post(path, { reason: 'Not damaged' });
    expect(declined.body).toMatchObject({ status: 'DECLINED', decisionReason: 'Not damaged' });
    expect(await shop.ledger(order.id)).toHaveLength(2);
    expect((await askRefund(order, 1000)).status).toBe(201);
  });

  it('returns only the rest when a partly refunded order is cancelled', async () => {
    const gateway = t.app.get<PaymentGateway>(PAYMENT_GATEWAY);
    const refund = vi.spyOn(gateway, 'refund');
    const { browser, order } = await paidOrder(await shop.createStock());
    const { body } = await askRefund(order, 2000);
    await shop.owner.post(`/admin/refund-requests/${body.id}/approve`);
    const waiting = (await askRefund(order, 1000)).body;
    await browser.post(`/orders/${order.id}/cancel`);
    await shop.runJobs();

    const mine = refund.mock.calls.map(([input]) => input);
    expect(mine.map((r) => r.amountPaise).sort()).toEqual([2000, 5000]);
    expect(new Set(mine.map((r) => r.key)).size).toBe(2);
    const entries = await shop.ledger(order.id);
    expect(entries.reduce((sum, [, amount]) => sum + Number(amount), 0)).toBe(0);
    // The request that was still waiting closes by itself.
    const late = await shop.owner.post(`/admin/refund-requests/${waiting.id}/approve`);
    expect(late.status).toBe(409);
    expect((await askRefund(order, 100)).status).toBe(409);
  });

  it('can never exceed the payment, whatever happens at the same moment', async () => {
    const { browser, order } = await paidOrder(await shop.createStock());
    const { body } = await askRefund(order, 6000);
    const approve = `/admin/refund-requests/${body.id}/approve`;
    await Promise.all([
      shop.owner.post(approve),
      shop.owner.post(approve),
      browser.post(`/orders/${order.id}/cancel`),
    ]);
    await shop.runJobs();
    const { refunds } = (await browser.get(`/orders/${order.id}`)).body as Order;
    expect(refunds.reduce((sum, r) => sum + r.amountPaise, 0)).toBe(7000);

    // The database refuses it too, without help from the code.
    const other = await paidOrder(await shop.createStock());
    const payment = await t.prisma.payment.findUniqueOrThrow({
      where: { orderId: other.order.id },
    });
    const insert = () =>
      t.prisma.refund.create({
        data: { paymentId: payment.id, amountPaise: 4000, reason: 'test', createdAt: new Date() },
      });
    const results = await Promise.allSettled([insert(), insert()]);
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
  });
});

describe('replacements', () => {
  const body = (stock: Stock, change: object = {}) => ({
    requestKey: randomUUID(),
    items: [{ packId: stock.half, quantity: 1 }],
    date: addDays(shop.date, 2),
    slotId: stock.slotId,
    reason: 'One packet leaked',
    ...change,
  });

  it('is a free order in the normal queue, made once', async () => {
    const stock = await shop.createStock();
    const { browser, order } = await paidOrder(stock);
    const path = `/admin/orders/${order.id}/replacement`;
    expect((await ops.post(path, body(stock))).status).toBe(409);
    await deliver(order);
    expect((await support.post(path, body(stock))).status).toBe(403);
    expect(
      (await ops.post(path, body(stock, { items: [{ packId: stock.litre, quantity: 1 }] }))).status,
    ).toBe(400);
    const tooMany = body(stock, { items: [{ packId: stock.half, quantity: 3 }] });
    expect((await ops.post(path, tooMany)).status).toBe(409);

    const input = body(stock);
    const results = await Promise.all([ops.post(path, input), ops.post(path, input)]);
    expect(results.map((r) => r.status)).toEqual([201, 201]);
    expect(results[0]!.body).toEqual(results[1]!.body);
    const { id } = results[0]!.body;
    const replacement = (await browser.get(`/orders/${id}`)).body;
    expect(replacement).toMatchObject({
      status: 'CONFIRMED',
      totalPaise: 0,
      replacementFor: { number: order.number },
      items: [{ quantity: 1, pricePaise: 0 }],
    });
    expect((await browser.get(`/orders/${order.id}`)).body.replacements).toEqual([
      results[0]!.body,
    ]);
    expect(await shop.ledger(id)).toEqual([]);
    // One of the two packets is already replaced.
    const again = body(stock, { items: [{ packId: stock.half, quantity: 2 }] });
    expect((await ops.post(path, again)).status).toBe(409);
    expect((await browser.post(`/orders/${id}/cancel`)).body.status).toBe('CANCELLED');
    expect((await ops.post(path, again)).status).toBe(201);
  });

  it('respects slot capacity and product limits', async () => {
    const full = await shop.createStock({ capacity: 1 });
    const { order } = await paidOrder(full);
    await deliver(order);
    const path = `/admin/orders/${order.id}/replacement`;
    const input = body(full);
    await t.prisma.slotException.create({
      data: { slotId: full.slotId, date: new Date(input.date), closed: false, capacity: 0 },
    });
    expect((await ops.post(path, input)).status).toBe(409);

    t.setTime(null);
    const scarce = await shop.createStock({ dailyLimit: 1000 });
    const second = await paidOrder(scarce);
    await deliver(second.order);
    await shop.owner.put(`/admin/products/${scarce.productId}/daily-limit`, { limit: 400 });
    const refused = await ops.post(`/admin/orders/${second.order.id}/replacement`, body(scarce));
    expect(refused.body.error.message).toContain('Not enough is left');
  });
});

describe('the dashboard', () => {
  it('counts the work, and sales match the ledger', async () => {
    const stock = await shop.createStock();
    const today = businessDate(new Date());
    // Other test files may share this database, so only the difference is compared.
    const total = async () =>
      (await shop.owner.get(`/admin/sales?from=${today}&to=${addDays(today, 30)}`)).body;
    const opening = await total();
    const first = await paidOrder(stock);
    const second = await paidOrder(stock);
    const { body: request } = await askRefund(first.order, 1500);
    t.setTime(`${shop.date}T03:00:00Z`);
    const before = (await support.get('/admin/dashboard')).body;
    const slot = before.today.slots.find((s: { slotId: string }) => s.slotId === stock.slotId);
    expect(slot).toMatchObject({ confirmed: 2, preparing: 0, delivered: 0 });
    expect(before.refundRequests).toBeGreaterThan(0);
    t.setTime(null);

    const sales = async (browser = shop.owner) =>
      browser.get(`/admin/sales?from=${today}&to=${today}`);
    const earlier = (await sales()).body;
    await shop.owner.post(`/admin/refund-requests/${request.id}/approve`);
    await shop.runJobs();
    const later = (await sales()).body;
    expect(later.refundsPaise - earlier.refundsPaise).toBe(1500);
    expect(later.netPaise).toBe(later.salesPaise - later.refundsPaise);
    expect((await sales(ops)).status).toBe(403);
    expect((await sales(support)).status).toBe(403);

    const yesterday = addDays(today, -1);
    const wrong = await shop.owner.get(`/admin/sales?from=${today}&to=${yesterday}`);
    expect(wrong.status).toBe(422);
    const empty = await shop.owner.get(`/admin/sales?from=${yesterday}&to=${yesterday}`);
    expect(empty.body.salesPaise).toBe(0);
    const entries = await t.prisma.ledgerEntry.groupBy({
      by: ['type'],
      where: { orderId: { in: [first.order.id, second.order.id] } },
      _sum: { amountPaise: true },
    });
    const ledger = (type: string) => entries.find((r) => r.type === type)?._sum.amountPaise ?? 0;
    const closing = await total();
    expect(ledger('PAYMENT')).toBeGreaterThan(0);
    expect(closing.salesPaise - opening.salesPaise).toBe(ledger('PAYMENT'));
    expect(closing.refundsPaise - opening.refundsPaise).toBe(-ledger('REFUND'));
  });
});
