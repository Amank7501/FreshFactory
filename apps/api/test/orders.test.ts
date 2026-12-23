import { addDays } from '@freshfactory/contracts';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { PAYMENT_GATEWAY, type PaymentGateway } from '../src/payments/gateway.js';
import { openShop, type Shop } from './shop.js';
import { startTestApp, type TestApp } from './support.js';

let t: TestApp;
let shop: Shop;
let gateway: PaymentGateway;
beforeAll(async () => {
  t = await startTestApp();
  shop = await openShop(t);
  gateway = t.app.get(PAYMENT_GATEWAY);
});
afterEach(() => {
  t.setTime(null);
  vi.restoreAllMocks();
});
afterAll(() => t.app.close());

const countHeld = (slotId: string) =>
  t.prisma.customerOrder.count({
    where: { slotId, status: { in: ['AWAITING_PAYMENT', 'CONFIRMED'] } },
  });

describe('the cart', () => {
  it('is priced by the server and explains problems', async () => {
    const stock = await shop.createStock({ dailyLimit: 2000 });
    const browser = t.customerBrowser();
    const quote = async (items: object[], date?: string) =>
      (await browser.post('/cart/quote', { items, date })).body;

    const good = await quote([
      { packId: stock.half, quantity: 2 },
      { packId: stock.litre, quantity: 1 },
    ]);
    expect(good).toMatchObject({ subtotalPaise: 13_800, totalPaise: 13_800, canOrder: true });

    // Both pack sizes use the same 2 litres.
    const tooMuch = await quote(
      [
        { packId: stock.half, quantity: 1 },
        { packId: stock.litre, quantity: 2 },
      ],
      shop.date,
    );
    expect(tooMuch.lines.map((l: { problem: string }) => l.problem)).toEqual([
      'NOT_ENOUGH',
      'NOT_ENOUGH',
    ]);
    const missing = await quote([
      { packId: 'gone', quantity: 1 },
      { packId: stock.half, quantity: 21 },
    ]);
    expect(missing.lines.map((l: { problem: string }) => l.problem)).toEqual([
      'UNAVAILABLE',
      'TOO_MANY',
    ]);
    expect(missing.canOrder).toBe(false);
    expect((await browser.post('/cart/quote', { items: [] })).status).toBe(422);
  });

  it('adds the delivery fee and enforces the smallest order', async () => {
    const stock = await shop.createStock();
    const settings = {
      deliveryFeePaise: 2050,
      minOrderPaise: 10_000,
      paymentMinutes: 15,
      maxQuantity: 20,
    };
    await shop.owner.put('/admin/order-settings', settings);
    try {
      const { browser, addressId } = await t.readyCustomer(stock.pincode);
      const small = await browser.post(
        '/orders',
        shop.orderBody(stock, addressId, { expectedTotalPaise: 9050 }),
      );
      expect(small.body.error.message).toBe('The smallest order is ₹100.');
      const big = await browser.post(
        '/orders',
        shop.orderBody(stock, addressId, {
          items: [{ packId: stock.half, quantity: 3 }],
          expectedTotalPaise: 12_550,
        }),
      );
      expect(big.body).toMatchObject({
        subtotalPaise: 10_500,
        deliveryFeePaise: 2050,
        totalPaise: 12_550,
      });
    } finally {
      await shop.owner.put('/admin/order-settings', {
        ...settings,
        deliveryFeePaise: 0,
        minOrderPaise: 0,
      });
    }
  });
});

describe('placing an order', () => {
  it('refuses anything that is not allowed right now', async () => {
    const stock = await shop.createStock();
    const other = await shop.createStock();
    const { browser, addressId } = await t.readyCustomer(stock.pincode);
    const stranger = await t.readyCustomer(stock.pincode);
    const unserved = await t.readyCustomer('999999');
    const today = addDays(shop.date, -3);
    const attempt = async (change: object, from = browser) =>
      (await from.post('/orders', shop.orderBody(stock, addressId, change))).status;

    expect(await attempt({ expectedTotalPaise: 6999 })).toBe(409);
    expect(await attempt({ addressId: stranger.addressId })).toBe(400);
    expect(await attempt({ addressId: unserved.addressId }, unserved.browser)).toBe(409);
    expect(await attempt({ slotId: other.slotId })).toBe(409);
    expect(await attempt({ date: today })).toBe(409);
    expect(await attempt({ date: addDays(today, 8) })).toBe(409);
    expect(await attempt({ items: [{ packId: stock.half, quantity: 0 }] })).toBe(422);
    const twice = { packId: stock.half, quantity: 1 };
    expect(await attempt({ items: [twice, twice] })).toBe(422);
    await shop.owner.put(`/admin/slots/${stock.slotId}/exceptions/${shop.date}`, {
      closed: true,
      capacity: null,
    });
    expect(await attempt({})).toBe(409);
    expect(await countHeld(stock.slotId)).toBe(0);
  });

  it('is refused from the exact moment of the cutoff', async () => {
    const stock = await shop.createStock();
    const { browser, addressId } = await t.readyCustomer(stock.pincode);
    const dayBefore = addDays(shop.date, -1);
    t.setTime(`${dayBefore}T15:30:00.000Z`);
    expect((await browser.post('/orders', shop.orderBody(stock, addressId))).status).toBe(409);
    t.setTime(`${dayBefore}T15:29:59.999Z`);
    expect((await browser.post('/orders', shop.orderBody(stock, addressId))).status).toBe(201);
  });

  it('needs complete customer details', async () => {
    const stock = await shop.createStock();
    const { browser } = await t.signInCustomer();
    expect((await browser.post('/orders', shop.orderBody(stock, 'any'))).status).toBe(403);
  });

  it('creates one order when Pay is pressed several times', async () => {
    const stock = await shop.createStock();
    const { browser, addressId } = await t.readyCustomer(stock.pincode);
    const body = shop.orderBody(stock, addressId);
    const results = await Promise.all([1, 2, 3, 4].map(() => browser.post('/orders', body)));
    expect(results.map((r) => r.status)).toEqual([201, 201, 201, 201]);
    expect(new Set(results.map((r) => r.body.id)).size).toBe(1);
    expect(await countHeld(stock.slotId)).toBe(1);
  });

  it('never overbooks a slot or a product when many people order at once', async () => {
    const slotStock = await shop.createStock({ capacity: 2 });
    const milkStock = await shop.createStock({ dailyLimit: 2500 });
    for (const [stock, message] of [
      [slotStock, /now full/],
      [milkStock, /not enough left/],
    ] as const) {
      const customers = await Promise.all(
        [1, 2, 3, 4, 5, 6].map(() => t.readyCustomer(stock.pincode)),
      );
      const results = await Promise.all(
        customers.map((c) => c.browser.post('/orders', shop.orderBody(stock, c.addressId))),
      );
      expect(results.filter((r) => r.status === 201)).toHaveLength(2);
      const refused = results.filter((r) => r.status === 409);
      expect(refused).toHaveLength(4);
      expect(refused[0]!.body.error.message).toMatch(message);
      expect(await countHeld(stock.slotId)).toBe(2);
    }
    const options = await t.customerBrowser().get(`/delivery-options?pincode=${slotStock.pincode}`);
    const day = options.body.dates.find((d: { date: string }) => d.date === shop.date);
    expect(day.slots[0].reason).toBe('FULL');
  });

  it('shows a product as unavailable on a date once too little is left', async () => {
    const stock = await shop.createStock({ dailyLimit: 1400 });
    await shop.placeOrder(stock);
    const { body } = await t.customerBrowser().get(`/catalogue/products/${stock.slug}`);
    expect(body.unavailableDates).toEqual([shop.date]);
  });

  it('gives up the older unpaid order when the customer starts another', async () => {
    const stock = await shop.createStock({ capacity: 1 });
    const { browser, addressId, order } = await shop.placeOrder(stock);
    const second = await browser.post('/orders', shop.orderBody(stock, addressId));
    expect(second.status).toBe(201);
    expect((await browser.get(`/orders/${order.id}`)).body.status).toBe('EXPIRED');
  });

  it('keeps its own prices, names and address', async () => {
    const stock = await shop.createStock();
    const { browser, addressId, order } = await shop.placeOrder(stock);
    await shop.owner.post(`/admin/variants/${stock.half}/prices`, { pricePaise: 9900 });
    await browser.delete(`/me/addresses/${addressId}`);
    const { body } = await browser.get(`/orders/${order.id}`);
    expect(body).toMatchObject({ totalPaise: 7000, address: { line1: '4B Lake View' } });
    expect(body.items[0]).toMatchObject({ pricePaise: 3500, quantity: 2 });
  });
});

describe('paying', () => {
  it('confirms once, records the money and tells the customer', async () => {
    const stock = await shop.createStock();
    const { browser, email, order } = await shop.placeOrder(stock);
    const paid = await shop.pay(browser, order.id);
    expect(paid).toMatchObject({ status: 'CONFIRMED', paymentStatus: 'PAID', canPay: false });
    await Promise.all([1, 2, 3].map(() => browser.post(`/orders/${order.id}/payment/verify`)));
    expect(await shop.ledger(order.id)).toEqual([
      ['PAYMENT', 7000],
      ['ORDER', -7000],
    ]);
    await shop.runJobs();
    await shop.runJobs();
    const emails = t.inbox.filter((e) => e.to === email && e.subject.includes(order.number));
    expect(emails).toHaveLength(1);
    expect(emails[0]!.text).toContain(`/orders/${order.id}`);
    const messages = (await browser.get('/me/notifications')).body.items;
    expect(messages).toMatchObject([{ title: `Order ${order.number} is confirmed`, read: false }]);
    await browser.post('/me/notifications/read');
    expect((await browser.get('/me/notifications')).body.items[0].read).toBe(true);
    expect((await browser.post(`/orders/${order.id}/payment`)).status).toBe(409);
  });

  it('can be tried again after a failure', async () => {
    const stock = await shop.createStock();
    const { browser, order } = await shop.placeOrder(stock);
    const failed = await shop.pay(browser, order.id, 'failure');
    expect(failed).toMatchObject({
      status: 'AWAITING_PAYMENT',
      paymentStatus: 'FAILED',
      canPay: true,
    });
    expect((await shop.pay(browser, order.id)).status).toBe('CONFIRMED');
  });

  it('refuses a different amount and a made-up result', async () => {
    const stock = await shop.createStock();
    const { browser, order } = await shop.placeOrder(stock);
    await browser.post(`/orders/${order.id}/payment`);
    const forged = { result: { paymentId: 'pay_1', signature: 'abcd' } };
    expect((await browser.post(`/orders/${order.id}/payment/verify`, forged)).status).toBe(400);
    vi.spyOn(gateway, 'listPayments').mockResolvedValue([
      { id: 'pay_small', status: 'captured', amountPaise: 100, currency: 'INR' },
    ]);
    const { body } = await browser.post(`/orders/${order.id}/payment/verify`);
    expect(body.status).toBe('AWAITING_PAYMENT');
  });

  it('does not count money the provider already returned', async () => {
    const stock = await shop.createStock();
    const { browser, order } = await shop.placeOrder(stock);
    await browser.post(`/orders/${order.id}/payment`);
    vi.spyOn(gateway, 'listPayments').mockResolvedValue([
      { id: 'pay_back', status: 'refunded', amountPaise: 7000, currency: 'INR' },
    ]);
    const { body } = await browser.post(`/orders/${order.id}/payment/verify`);
    expect(body).toMatchObject({ status: 'AWAITING_PAYMENT', paymentStatus: 'FAILED' });
  });

  it('expires unpaid orders and frees the place', async () => {
    const stock = await shop.createStock({ capacity: 1 });
    const first = await shop.placeOrder(stock);
    const second = await t.readyCustomer(stock.pincode);
    const body = shop.orderBody(stock, second.addressId);
    expect((await second.browser.post('/orders', body)).status).toBe(409);
    shop.minutesLater(16);
    await shop.runJobs();
    const expired = (await first.browser.get(`/orders/${first.order.id}`)).body;
    expect(expired).toMatchObject({ status: 'EXPIRED', canPay: false, canCancel: false });
    expect(t.lastEmail(first.email).subject).toBe(`Order ${first.order.number} expired`);
    expect((await second.browser.post('/orders', body)).status).toBe(201);
  });

  it('finds a payment by itself when the browser was closed', async () => {
    const stock = await shop.createStock();
    const { browser, order } = await shop.placeOrder(stock);
    await browser.post(`/orders/${order.id}/payment`);
    vi.spyOn(gateway, 'listPayments').mockResolvedValue([
      { id: `pay_${order.id}`, status: 'captured', amountPaise: 7000, currency: 'INR' },
    ]);
    shop.minutesLater(2);
    await shop.runJobs();
    expect((await browser.get(`/orders/${order.id}`)).body.status).toBe('CONFIRMED');
  });

  it('accepts a late payment only while there is room, and otherwise returns it', async () => {
    const stock = await shop.createStock({ capacity: 1 });
    const pays = async (id: string) => {
      vi.spyOn(gateway, 'listPayments').mockResolvedValue([
        { id: `pay_${id}`, status: 'captured', amountPaise: 7000, currency: 'INR' },
      ]);
    };
    const first = await shop.placeOrder(stock);
    await first.browser.post(`/orders/${first.order.id}/payment`);
    shop.minutesLater(16);
    await shop.runJobs();

    const second = await shop.placeOrder(stock);
    await second.browser.post(`/orders/${second.order.id}/payment`);
    await pays(first.order.id);
    await first.browser.post(`/orders/${first.order.id}/payment/verify`);
    await shop.runJobs();
    const late = (await first.browser.get(`/orders/${first.order.id}`)).body;
    expect(late).toMatchObject({
      status: 'EXPIRED',
      refunds: [{ status: 'COMPLETED', amountPaise: 7000 }],
    });
    expect(await shop.ledger(first.order.id)).toEqual([
      ['PAYMENT', 7000],
      ['REFUND', -7000],
    ]);

    vi.restoreAllMocks();
    shop.minutesLater(40);
    await shop.runJobs();
    await pays(second.order.id);
    const { body } = await second.browser.post(`/orders/${second.order.id}/payment/verify`);
    expect(body.status).toBe('CONFIRMED');
  });

  it('returns a late payment for an order the customer has replaced', async () => {
    const stock = await shop.createStock();
    const { browser, addressId, order } = await shop.placeOrder(stock);
    await browser.post(`/orders/${order.id}/payment`);
    await browser.post('/orders', shop.orderBody(stock, addressId));
    vi.spyOn(gateway, 'listPayments').mockResolvedValue([
      { id: `pay_${order.id}`, status: 'captured', amountPaise: 7000, currency: 'INR' },
    ]);
    await browser.post(`/orders/${order.id}/payment/verify`);
    vi.restoreAllMocks();
    await shop.runJobs();
    expect((await browser.get(`/orders/${order.id}`)).body).toMatchObject({
      status: 'EXPIRED',
      refunds: [{ status: 'COMPLETED', amountPaise: 7000 }],
    });
  });

  it('stays consistent when expiry and payment happen together', async () => {
    const stock = await shop.createStock();
    const { browser, order } = await shop.placeOrder(stock);
    await browser.post(`/orders/${order.id}/payment`);
    vi.spyOn(gateway, 'listPayments').mockResolvedValue([
      { id: `pay_${order.id}`, status: 'captured', amountPaise: 7000, currency: 'INR' },
    ]);
    shop.minutesLater(16);
    await Promise.all([
      shop.runJobs(),
      browser.post(`/orders/${order.id}/payment/verify`),
      browser.post(`/orders/${order.id}/payment/verify`),
    ]);
    expect((await browser.get(`/orders/${order.id}`)).body.status).toBe('CONFIRMED');
    expect(await shop.ledger(order.id)).toHaveLength(2);
  });
});

describe('cancelling', () => {
  it('refunds in full before the cutoff, once', async () => {
    const stock = await shop.createStock({ capacity: 1 });
    const { browser, order, email } = await shop.placeOrder(stock);
    await shop.pay(browser, order.id);
    const results = await Promise.all(
      [1, 2, 3].map(() => browser.post(`/orders/${order.id}/cancel`)),
    );
    expect(results.map((r) => r.status).sort()).toEqual([200, 409, 409]);
    await Promise.all([shop.runJobs(), shop.runJobs()]);
    await shop.runJobs();
    const { body } = await browser.get(`/orders/${order.id}`);
    expect(body).toMatchObject({ status: 'CANCELLED', refunds: [{ status: 'COMPLETED' }] });
    const entries = await shop.ledger(order.id);
    expect(entries.map(([type]) => type)).toEqual(['PAYMENT', 'ORDER', 'ORDER_REVERSAL', 'REFUND']);
    expect(entries.reduce((sum, [, amount]) => sum + Number(amount), 0)).toBe(0);
    expect(t.lastEmail(email).subject).toBe(`Refund for order ${order.number}`);
    expect(await countHeld(stock.slotId)).toBe(0);
  });

  it('is closed to customers from the cutoff, but not to an Owner/Admin', async () => {
    const stock = await shop.createStock();
    const { browser, order } = await shop.placeOrder(stock);
    await shop.pay(browser, order.id);
    t.setTime(order.cutoffAt);
    expect((await browser.get(`/orders/${order.id}`)).body.canCancel).toBe(false);
    expect((await browser.post(`/orders/${order.id}/cancel`)).status).toBe(409);
    const path = `/admin/orders/${order.id}`;
    expect((await shop.owner.post(`${path}/cancel`, {})).status).toBe(422);
    const { body } = await shop.owner.post(`${path}/cancel`, { reason: 'Vehicle broke down' });
    expect(body).toMatchObject({ status: 'CANCELLED', refunds: [{ status: 'PENDING' }] });
    expect(body.events.at(-1)).toMatchObject({
      staffName: 'OWNER_ADMIN',
      reason: 'Vehicle broke down',
    });
    const audit = (await shop.owner.get('/audit-events')).body.items[0];
    expect(audit).toMatchObject({ action: 'order.cancelled', entityLabel: order.number });
    // The internal reason stays internal.
    expect((await browser.get(`/orders/${order.id}`)).text).not.toContain('Vehicle');
  });

  it('retries a refund with the same key until the provider clearly refuses', async () => {
    const stock = await shop.createStock();
    const { browser, order } = await shop.placeOrder(stock);
    await shop.pay(browser, order.id);
    const { GatewayRefusal } = await import('../src/payments/gateway.js');
    const refund = vi
      .spyOn(gateway, 'refund')
      .mockRejectedValueOnce(new Error('timeout'))
      .mockRejectedValueOnce(new GatewayRefusal('Not enough balance'))
      .mockResolvedValueOnce({ id: 'rfnd_1', status: 'pending' });
    const lookup = vi
      .spyOn(gateway, 'getRefund')
      .mockResolvedValue({ id: 'rfnd_1', status: 'processed' });
    await browser.post(`/orders/${order.id}/cancel`);
    await shop.runJobs();
    expect((await browser.get(`/orders/${order.id}`)).body.refunds[0].status).toBe('FAILED');
    for (const minutes of [5, 60, 600]) {
      shop.minutesLater(minutes);
      await shop.runJobs();
    }
    const keys = refund.mock.calls.map(([input]) => input.key);
    expect(keys).toHaveLength(3);
    expect(keys[1]).toBe(keys[0]);
    expect(keys[2]).not.toBe(keys[0]);
    expect(lookup).toHaveBeenCalledTimes(1);
    expect((await browser.get(`/orders/${order.id}`)).body.refunds[0].status).toBe('COMPLETED');
  });

  it('returns money that arrives after an unpaid order was cancelled', async () => {
    const stock = await shop.createStock();
    const { browser, order } = await shop.placeOrder(stock);
    await browser.post(`/orders/${order.id}/payment`);
    await browser.post(`/orders/${order.id}/cancel`);
    vi.spyOn(gateway, 'listPayments').mockResolvedValue([
      { id: `pay_${order.id}`, status: 'captured', amountPaise: 7000, currency: 'INR' },
    ]);
    await browser.post(`/orders/${order.id}/payment/verify`);
    await shop.runJobs();
    const { body } = await browser.get(`/orders/${order.id}`);
    expect(body).toMatchObject({ status: 'CANCELLED', refunds: [{ status: 'COMPLETED' }] });
  });
});

describe('privacy', () => {
  it('hides orders from other customers', async () => {
    const stock = await shop.createStock();
    const { order } = await shop.placeOrder(stock);
    const { browser } = await t.signInCustomer();
    expect((await browser.get('/orders')).body.items).toEqual([]);
    expect((await browser.get(`/orders/${order.id}`)).status).toBe(404);
    for (const action of ['cancel', 'payment', 'payment/verify']) {
      expect((await browser.post(`/orders/${order.id}/${action}`)).status, action).toBe(404);
    }
    const test = await browser.post(`/orders/${order.id}/payment/test`, { outcome: 'success' });
    expect(test.status).toBe(404);
  });

  it('lets staff find an order by part of its number', async () => {
    const stock = await shop.createStock();
    const { order, email } = await shop.placeOrder(stock);
    const { browser } = await t.signInStaff('SUPPORT');
    const found = await browser.get(`/admin/orders?search=${order.number.slice(3).toLowerCase()}`);
    expect(found.body.items).toMatchObject([{ id: order.id, customerName: 'Asha Rao' }]);
    expect((await browser.get(`/admin/orders/${order.id}`)).body.customer.email).toBe(email);
  });
});

it('money records cannot be changed', async () => {
  const stock = await shop.createStock();
  const { browser, order } = await shop.placeOrder(stock);
  await shop.pay(browser, order.id);
  const change = t.prisma.ledgerEntry.updateMany({ data: { amountPaise: 0 } });
  await expect(change).rejects.toThrow(/append-only/);
  await expect(t.prisma.ledgerEntry.deleteMany()).rejects.toThrow(/append-only/);
});
