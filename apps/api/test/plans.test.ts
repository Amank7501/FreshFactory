import { randomUUID } from 'node:crypto';
import {
  addDays,
  businessDate,
  weekdayOf,
  type Order,
  type PlanDelivery,
  type Subscription,
} from '@freshfactory/contracts';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { PAYMENT_GATEWAY, type PaymentGateway } from '../src/payments/gateway.js';
import { PlanWorkService } from '../src/subscriptions/plan-work.service.js';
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
afterEach(() => t.setTime(null));
afterAll(() => t.app.close());

type Stock = Awaited<ReturnType<Shop['createStock']>>;
type Customer = Awaited<ReturnType<TestApp['readyCustomer']>>;
const today = businessDate(new Date());
const day = (n: number) => addDays(today, n);
const DAILY = [0, 1, 2, 3, 4, 5, 6];
/** Just after the usual cutoff of 9 pm for a delivery on this date. */
const afterCutoff = (date: string) => t.setTime(`${addDays(date, -1)}T15:31:00Z`);

const addMoney = async (browser: Browser, amountPaise: number, outcome = 'success') => {
  const { body } = await browser.post('/balance/top-ups', {
    requestKey: randomUUID(),
    amountPaise,
  });
  await browser.post(`/balance/top-ups/${body.id}/payment`);
  return browser.post(`/balance/top-ups/${body.id}/payment/test`, { outcome });
};
const balance = async (browser: Browser) => (await browser.get('/balance')).body.balancePaise;
const planBody = (stock: Stock, addressId: string, change: object = {}) => ({
  requestKey: randomUUID(),
  packId: stock.half,
  quantity: 2,
  weekdays: DAILY,
  slotId: stock.slotId,
  addressId,
  startDate: day(2),
  ...change,
});
const startPlan = async (customer: Customer, stock: Stock, change: object = {}) => {
  const { body, status } = await customer.browser.post(
    '/subscriptions',
    planBody(stock, customer.addressId, change),
  );
  if (status !== 201) throw new Error(`Plan failed: ${JSON.stringify(body)}`);
  return body as Subscription;
};
const setUp = async (options: { capacity?: number; money?: number; plan?: object } = {}) => {
  const stock = await shop.createStock({ capacity: options.capacity });
  const customer = await t.readyCustomer(stock.pincode);
  if (options.money) await addMoney(customer.browser, options.money);
  return { stock, ...customer, plan: await startPlan(customer, stock, options.plan) };
};
const read = async (browser: Browser, id: string) =>
  (await browser.get(`/subscriptions/${id}`)).body as Subscription;
const on = (plan: Subscription, date: string): PlanDelivery | undefined =>
  plan.coming.find((d) => d.date === date);

describe('balance', () => {
  it('adds money once, however often the payment is reported', async () => {
    const { browser } = await t.signInCustomer();
    const requestKey = randomUUID();
    const first = await browser.post('/balance/top-ups', { requestKey, amountPaise: 20000 });
    const again = await browser.post('/balance/top-ups', { requestKey, amountPaise: 20000 });
    expect(again.body.id).toBe(first.body.id);
    const path = `/balance/top-ups/${first.body.id}/payment`;
    await browser.post(path);
    expect(await balance(browser)).toBe(0);
    await browser.post(`${path}/test`, { outcome: 'success' });
    await Promise.all([1, 2, 3].map(() => browser.post(`${path}/verify`)));
    await shop.runJobs();
    const { body } = await browser.get('/balance');
    expect(body).toMatchObject({ balancePaise: 20000, entries: [{ type: 'TOP_UP' }] });
    expect(body.entries).toHaveLength(1);

    const other = await t.signInCustomer();
    expect((await other.browser.post(path)).status).toBe(404);
    expect((await other.browser.post(`${path}/verify`)).status).toBe(404);
  });

  it('keeps to the limits, and a failed payment adds nothing', async () => {
    const { browser } = await t.signInCustomer();
    const start = (amountPaise: number) =>
      browser.post('/balance/top-ups', { requestKey: randomUUID(), amountPaise });
    expect((await start(9900)).status).toBe(400);
    expect((await start(500100)).status).toBe(400);
    expect((await addMoney(browser, 500000, 'failure')).body.status).toBe('FAILED');
    expect(await balance(browser)).toBe(0);
    await addMoney(browser, 500000);
    await addMoney(browser, 500000);
    expect((await start(10000)).body.error.message).toContain('up to ₹10,000');
  });

  it('counts money that arrives after the time to pay', async () => {
    const { browser } = await t.signInCustomer();
    const { body } = await addMoney(browser, 10000, 'delay');
    expect(body.status).toBe('PENDING');
    shop.minutesLater(60);
    const listPayments = vi
      .spyOn(t.app.get<PaymentGateway>(PAYMENT_GATEWAY), 'listPayments')
      .mockResolvedValue([
        { id: `pay_${body.id}`, status: 'captured', amountPaise: 10000, currency: 'INR' },
      ]);
    await browser.post(`/balance/top-ups/${body.id}/payment/verify`);
    listPayments.mockRestore();
    expect(await balance(browser)).toBe(10000);
  });

  it('is off when prepaid balances are switched off', async () => {
    const closed = await startTestApp({ PREPAID_BALANCE: 'off' });
    try {
      const { browser } = await closed.signInCustomer();
      expect((await browser.get('/config')).body.subscriptions).toBeNull();
      const add = { requestKey: randomUUID(), amountPaise: 10000 };
      expect((await browser.post('/balance/top-ups', add)).status).toBe(503);
    } finally {
      await closed.app.close();
    }
  });

  it('refuses entries that break its rules, whatever the code does', async () => {
    const { browser, email } = await t.signInCustomer();
    await addMoney(browser, 10000);
    const { id: customerId } = await t.prisma.customer.findUniqueOrThrow({ where: { email } });
    const take = (amountPaise: number) =>
      t.prisma.ledgerEntry.create({
        data: { customerId, account: 'BALANCE', type: 'ADJUSTMENT', amountPaise: -amountPaise },
      });
    await expect(take(10001)).rejects.toThrow('below zero');
    const results = await Promise.allSettled([take(6000), take(6000)]);
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    expect(await balance(browser)).toBe(4000);
  });
});

describe('returning unused money', () => {
  it('goes back to the newest payments, after an Owner/Admin approves', async () => {
    const { browser, email } = await t.signInCustomer();
    await addMoney(browser, 10000);
    await addMoney(browser, 20000);
    expect((await browser.post('/balance/returns', { amountPaise: 30001 })).status).toBe(409);
    await browser.post('/balance/returns', { amountPaise: 25000 });
    expect((await browser.post('/balance/returns', { amountPaise: 100 })).status).toBe(409);
    const { items } = (await support.get('/admin/balance-returns')).body;
    const request = items.find((r: { amountPaise: number }) => r.amountPaise === 25000);
    expect(request).toMatchObject({ transferPaise: 0, balancePaise: 30000, requestedBy: null });
    const path = `/admin/balance-returns/${request.id}/approve`;
    expect((await support.post(path)).status).toBe(403);
    const both = await Promise.all([shop.owner.post(path), shop.owner.post(path)]);
    expect(both.map((r) => r.status).sort()).toEqual([200, 409]);
    expect(await balance(browser)).toBe(5000);

    const refunds = await t.prisma.refund.findMany({
      where: { balanceReturnId: request.id },
      include: { payment: true },
    });
    expect(refunds.map((r) => [r.payment.amountPaise, r.amountPaise]).sort()).toEqual([
      [10000, 5000],
      [20000, 20000],
    ]);
    await shop.runJobs();
    await shop.runJobs();
    expect((await browser.get('/balance')).body.latestReturn).toEqual({
      amountPaise: 25000,
      status: 'APPROVED',
      isComplete: true,
    });
    expect(t.lastEmail(email).subject).toBe('We returned ₹250 from your balance');
  });

  it('needs a bank transfer for payments that are too old', async () => {
    const { browser, email } = await t.signInCustomer();
    await addMoney(browser, 10000);
    t.setTime(`${day(200)}T06:00:00Z`);
    await browser.post('/balance/returns', { amountPaise: 10000 });
    const row = await t.prisma.balanceReturn.findFirstOrThrow({ where: { customer: { email } } });
    const path = `/admin/balance-returns/${row.id}/approve`;
    expect((await shop.owner.post(path)).body.error.message).toContain('bank transfer');
    expect(await balance(browser)).toBe(10000);
    const approved = await shop.owner.post(path, { transferReference: 'UTR 123' });
    expect(approved.body).toMatchObject({ transferPaise: 10000, isComplete: true });
    expect(await balance(browser)).toBe(0);
  });

  it('lets only an Owner/Admin correct a balance, once per request', async () => {
    const { browser, email } = await t.signInCustomer();
    const { id } = await t.prisma.customer.findUniqueOrThrow({ where: { email } });
    const path = `/admin/customers/${id}/balance/adjustments`;
    const body = { requestKey: randomUUID(), amountPaise: 5000, reason: 'Goodwill secret' };
    expect((await ops.post(path, body)).status).toBe(403);
    await Promise.all([shop.owner.post(path, body), shop.owner.post(path, body)]);
    expect(await balance(browser)).toBe(5000);
    expect((await browser.get('/balance')).text).not.toContain('secret');
    const tooMuch = { requestKey: randomUUID(), amountPaise: -5001, reason: 'Wrong' };
    expect((await shop.owner.post(path, tooMuch)).status).toBe(409);
  });
});

describe('plans', () => {
  it('plans the chosen days and starts once per request', async () => {
    const stock = await shop.createStock();
    const customer = await t.readyCustomer(stock.pincode);
    const weekdays = [weekdayOf(day(2)), weekdayOf(day(4))].sort();
    const body = planBody(stock, customer.addressId, { weekdays });
    const [first, second] = await Promise.all([
      customer.browser.post('/subscriptions', body),
      customer.browser.post('/subscriptions', body),
    ]);
    expect(first.body.id).toBe(second.body.id);
    const plan = first.body as Subscription;
    expect(plan.coming.map((d) => d.date)).toEqual([day(2), day(4)]);
    expect(plan).toMatchObject({ nextDate: day(2), deliveryPaise: 7000 });
    expect((await customer.browser.get('/subscriptions')).body.items).toHaveLength(1);

    const other = await t.readyCustomer(stock.pincode);
    expect((await other.browser.get(`/subscriptions/${plan.id}`)).status).toBe(404);
    expect((await other.browser.post(`/subscriptions/${plan.id}/cancel`)).status).toBe(404);
    const skip = await other.browser.put(`/subscriptions/${plan.id}/deliveries/${day(2)}`, {
      skip: true,
    });
    expect(skip.status).toBe(404);
    const stolen = planBody(stock, customer.addressId);
    expect((await other.browser.post('/subscriptions', stolen)).status).toBe(400);
  });

  it('orders and charges each delivery exactly once at the cutoff', async () => {
    const { browser, plan, email } = await setUp({ money: 50000 });
    const [delivery] = await t.prisma.subscriptionDelivery.findMany({
      where: { subscriptionId: plan.id },
      orderBy: { date: 'asc' },
      take: 1,
    });
    const work = t.app.get(PlanWorkService);
    await work.order(delivery!.id);
    expect(await balance(browser)).toBe(50000);

    afterCutoff(day(2));
    await Promise.all([work.order(delivery!.id), work.order(delivery!.id), shop.runJobs()]);
    await shop.runJobs();
    expect(await balance(browser)).toBe(43000);
    const { items } = (await browser.get('/orders')).body as { items: Order[] };
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({
      status: 'CONFIRMED',
      date: day(2),
      totalPaise: 7000,
      paymentStatus: 'PAID',
      subscriptionId: plan.id,
      canCancel: false,
      events: [{ type: 'FROM_PLAN' }],
    });
    const seen = on(await read(browser, plan.id), day(2));
    expect(seen).toMatchObject({
      status: 'ORDERED',
      order: { id: items[0]!.id },
      canChange: false,
    });

    // It joins the usual preparation, and money goes back to the balance.
    const [move] = [{ orderIds: [items[0]!.id], from: 'CONFIRMED', to: 'PREPARING' }];
    expect((await ops.post('/admin/orders/status', move)).body.changed).toBe(1);
    const asked = await support.post(`/admin/orders/${items[0]!.id}/refund-requests`, {
      amountPaise: 3500,
      reason: 'One was torn',
    });
    await shop.owner.post(`/admin/refund-requests/${asked.body.id}/approve`);
    expect(await balance(browser)).toBe(46500);
    const cancelled = await shop.owner.post(`/admin/orders/${items[0]!.id}/cancel`, {
      reason: 'Van broke down',
    });
    expect(cancelled.body).toMatchObject({ refundablePaise: 0, status: 'CANCELLED' });
    expect(await balance(browser)).toBe(50000);
    const order = (await browser.get(`/orders/${items[0]!.id}`)).body as Order;
    expect(order.refunds.map((r) => [r.amountPaise, r.toBalance])).toEqual([
      [3500, true],
      [3500, true],
    ]);
    await shop.runJobs();
    expect(t.lastEmail(email).text).toContain('We returned ₹35 to your balance.');
  });

  it('never spends the same money twice across plans', async () => {
    const { browser, stock, addressId, email } = await setUp({ money: 10000 });
    await startPlan({ browser, addressId, email }, stock);
    afterCutoff(day(2));
    await shop.runJobs();
    expect(await balance(browser)).toBe(3000);
    expect((await browser.get('/orders')).body.items).toHaveLength(1);
  });

  it('charges the price in force at the cutoff, and tells customers before it changes', async () => {
    const { browser, stock, email } = await setUp({ money: 50000 });
    await shop.owner.post(`/admin/variants/${stock.half}/prices`, {
      pricePaise: 4000,
      startsAt: `${day(2)}T00:00:00Z`,
    });
    await shop.runJobs();
    expect(t.lastEmail(email).text).toContain('costs ₹40 instead of ₹35');
    afterCutoff(day(2));
    await shop.runJobs();
    afterCutoff(day(3));
    await shop.runJobs();
    const { items } = (await browser.get('/orders')).body as { items: Order[] };
    expect(items.map((o) => o.totalPaise)).toEqual([8000, 7000]);
  });

  it('pauses after three deliveries without enough money, and starts again', async () => {
    const { browser, plan, email } = await setUp();
    for (const n of [2, 3, 4]) {
      afterCutoff(day(n));
      await shop.runJobs();
    }
    await shop.runJobs();
    const paused = await read(browser, plan.id);
    expect(paused).toMatchObject({ status: 'PAUSED', nextDate: null });
    expect(on(paused, day(4))).toMatchObject({ status: 'MISSED', problem: 'LOW_BALANCE' });
    expect(t.lastEmail(email).text).toContain('3 times in a row');
    expect((await browser.get('/orders')).body.items).toEqual([]);

    const resumed = (await browser.post(`/subscriptions/${plan.id}/resume`)).body;
    expect(resumed).toMatchObject({ status: 'ACTIVE', nextDate: day(5) });
  });

  it('warns once when the balance is low', async () => {
    const { browser, email } = await setUp({ money: 15000 });
    const warnings = () =>
      t.inbox.filter((e) => e.to === email && e.subject === 'Your balance is low').length;
    afterCutoff(day(2));
    await shop.runJobs();
    expect(await balance(browser)).toBe(8000);
    expect(warnings()).toBe(1);
    afterCutoff(day(3));
    await shop.runJobs();
    expect(warnings()).toBe(1);
  });

  it('catches up after downtime, but not once the delivery time has started', async () => {
    const { browser, plan } = await setUp({ money: 50000 });
    // The first slot has started at 6 am, and the second is past its cutoff.
    t.setTime(`${day(2)}T15:45:00Z`);
    await shop.runJobs();
    const after = await read(browser, plan.id);
    expect(on(after, day(2))).toMatchObject({ status: 'MISSED', problem: 'TOO_LATE' });
    expect(on(after, day(3))?.status).toBe('ORDERED');
    expect(await balance(browser)).toBe(43000);
  });
});

describe('changing a plan', () => {
  it('skips, restores and changes one date until exactly the cutoff', async () => {
    const { browser, plan } = await setUp({ money: 50000 });
    const change = (n: number, body: object) =>
      browser.put(`/subscriptions/${plan.id}/deliveries/${day(n)}`, body);
    expect(on((await change(2, { skip: true })).body, day(2))?.status).toBe('SKIPPED');
    await change(3, { skip: true });
    await change(3, { skip: false, quantity: 1 });
    t.setTime(`${day(1)}T15:29:59Z`);
    expect((await change(2, { skip: false })).status).toBe(200);
    expect((await change(2, { skip: true })).status).toBe(200);
    t.setTime(`${day(1)}T15:30:00Z`);
    expect((await change(2, { skip: false })).status).toBe(409);
    expect((await change(9, { skip: true })).status).toBe(404);
    afterCutoff(day(3));
    await shop.runJobs();
    const { items } = (await browser.get('/orders')).body as { items: Order[] };
    expect(items.map((o) => [o.date, o.totalPaise])).toEqual([[day(3), 3500]]);
  });

  it('applies new choices to open dates and keeps single-date choices', async () => {
    const { browser, plan, stock, addressId } = await setUp({ money: 90000 });
    await browser.put(`/subscriptions/${plan.id}/deliveries/${day(4)}`, { skip: true });
    await browser.put(`/subscriptions/${plan.id}/deliveries/${day(5)}`, {
      skip: false,
      quantity: 5,
    });
    // Past its cutoff, but not handled yet.
    afterCutoff(day(2));
    const { body } = await browser.patch(`/subscriptions/${plan.id}`, {
      quantity: 3,
      weekdays: DAILY.filter((d) => d !== weekdayOf(day(6))),
      slotId: stock.slotId,
      addressId,
    });
    const quantities = (body as Subscription).coming.map((d) => [d.date, d.status, d.quantity]);
    expect(quantities.slice(0, 5)).toEqual([
      [day(2), 'PLANNED', 2],
      [day(3), 'PLANNED', 3],
      [day(4), 'SKIPPED', 3],
      [day(5), 'PLANNED', 5],
      [day(7), 'PLANNED', 3],
    ]);
  });

  it('pauses between two dates, reminds, and starts again by itself', async () => {
    const { browser, plan, email } = await setUp({ money: 90000 });
    const pause = (from: string, until: string) =>
      browser.post(`/subscriptions/${plan.id}/pause`, { from, until });
    expect((await pause(today, day(5))).status).toBe(400);
    expect((await pause(day(3), day(3))).status).toBe(422);
    expect((await pause(day(3), day(61))).status).toBe(400);
    const { body } = await pause(day(3), day(6));
    expect(body.coming.map((d: PlanDelivery) => d.date)).toEqual([day(2), day(6), day(7)]);
    // The delivery before the pause is ordered first, so it is not missed in the meantime.
    afterCutoff(day(2));
    await shop.runJobs();
    t.setTime(`${day(4)}T05:00:00Z`);
    await shop.runJobs();
    expect(t.lastEmail(email).subject).toBe('Your deliveries start again soon');
    t.setTime(`${day(6)}T03:00:00Z`);
    expect(await read(browser, plan.id)).toMatchObject({ pausedFrom: null, resumeOn: null });
  });

  it('cancels open dates and still delivers one past its cutoff', async () => {
    const { browser, plan } = await setUp({ money: 90000 });
    afterCutoff(day(2));
    const { body } = await browser.post(`/subscriptions/${plan.id}/cancel`);
    expect(body.coming.map((d: PlanDelivery) => d.date)).toEqual([day(2)]);
    await shop.runJobs();
    expect(await balance(browser)).toBe(83000);
    expect((await browser.post(`/subscriptions/${plan.id}/resume`)).status).toBe(409);
  });

  it('keeps an address while a plan needs it, and lets it go afterwards', async () => {
    const { browser, plan, addressId } = await setUp();
    const remove = () => browser.delete(`/me/addresses/${addressId}`);
    expect((await remove()).status).toBe(409);
    await browser.post(`/subscriptions/${plan.id}/cancel`);
    expect((await remove()).status).toBe(204);
    expect(await read(browser, plan.id)).toMatchObject({ status: 'CANCELLED', address: null });
  });

  it('lets staff skip, pause and cancel with a reason that stays internal', async () => {
    const { browser, plan } = await setUp();
    const path = `/admin/subscriptions/${plan.id}`;
    const skip = `${path}/deliveries/${day(2)}`;
    expect((await support.put(skip, { skip: true })).status).toBe(422);
    await support.put(skip, { skip: true, reason: 'Asked by phone' });
    await ops.post(`${path}/pause`, { from: day(3), until: day(5), reason: 'Asked by phone' });
    await support.post(`${path}/cancel`, { reason: 'Asked by phone' });
    const seen = await browser.get(`/subscriptions/${plan.id}`);
    expect(seen.body.status).toBe('CANCELLED');
    expect(seen.text).not.toContain('by phone');
    const audit = (await shop.owner.get('/audit-events')).body.items.slice(0, 3);
    expect(audit.map((a: { action: string }) => a.action)).toEqual([
      'plan.cancelled',
      'plan.paused',
      'plan.date_skipped',
    ]);
    const found = await support.get(`/admin/subscriptions?search=${plan.number}`);
    expect(found.body.items).toMatchObject([{ id: plan.id, customerName: 'Asha Rao' }]);
  });
});

describe('places', () => {
  it('are shared with one-time orders and never overbooked', async () => {
    const stock = await shop.createStock({ capacity: 3 });
    const people = await Promise.all([1, 2, 3, 4, 5].map(() => t.readyCustomer(stock.pincode)));
    const date = day(3);
    await Promise.all(
      people.map(({ browser, addressId }, i) =>
        i % 2
          ? browser.post('/orders', shop.orderBody(stock, addressId, { date }))
          : browser.post('/subscriptions', planBody(stock, addressId)),
      ),
    );
    const held = await t.prisma.subscriptionDelivery.count({
      where: { slotId: stock.slotId, date: new Date(date), problem: null },
    });
    const orders = await t.prisma.customerOrder.count({ where: { slotId: stock.slotId } });
    expect(held + orders).toBe(3);
  });

  it('go to a waiting plan when one becomes free, and count towards the daily limit', async () => {
    const stock = await shop.createStock({ capacity: 1 });
    const first = await t.readyCustomer(stock.pincode);
    const second = await t.readyCustomer(stock.pincode);
    const one = await startPlan(first, stock);
    const two = await startPlan(second, stock);
    expect(on(two, day(2))).toMatchObject({ status: 'PLANNED', problem: 'FULL' });
    const refused = await second.browser.post('/orders', shop.orderBody(stock, second.addressId));
    expect(refused.body.error.message).toContain('now full');
    await first.browser.post(`/subscriptions/${one.id}/cancel`);
    shop.minutesLater(16);
    await shop.runJobs();
    expect(on(await read(second.browser, two.id), day(2))?.problem).toBeNull();

    await shop.owner.put(`/admin/products/${stock.productId}/daily-limit`, { limit: 1500 });
    const path = `/subscriptions/${two.id}/deliveries/${day(2)}`;
    expect((await second.browser.put(path, { skip: false, quantity: 4 })).status).toBe(409);
    expect((await second.browser.put(path, { skip: false, quantity: 3 })).status).toBe(200);
  });

  it('are not charged when the date is closed or the product is hidden', async () => {
    const { browser, plan, stock } = await setUp({ money: 50000 });
    await shop.owner.put(`/admin/slots/${stock.slotId}/exceptions/${day(2)}`, {
      closed: true,
      capacity: null,
    });
    afterCutoff(day(2));
    await shop.runJobs();
    await shop.owner.put(`/admin/products/${stock.productId}/status`, { status: 'HIDDEN' });
    afterCutoff(day(3));
    await shop.runJobs();
    const after = await read(browser, plan.id);
    expect(after.coming.filter((d) => d.status === 'MISSED').map((d) => d.problem)).toEqual([
      'CLOSED',
      'UNAVAILABLE',
    ]);
    expect(after.status).toBe('ACTIVE');
    expect(await balance(browser)).toBe(50000);
  });
});

it('plans supply from final demand and keeps a record of it', async () => {
  const { stock, plan } = await setUp({ money: 50000 });
  const buyer = await t.readyCustomer(stock.pincode);
  const { body: order } = await buyer.browser.post(
    '/orders',
    shop.orderBody(stock, buyer.addressId, { date: day(2) }),
  );
  await shop.pay(buyer.browser, order.id);
  await ops.put(`/admin/products/${stock.productId}/milk`, { milkMlPerMeasure: 1000 });
  const slotOf = async () =>
    (await ops.get(`/admin/demand?date=${day(2)}`)).body.slots.find(
      (s: { slotId: string }) => s.slotId === stock.slotId,
    );
  expect(await slotOf()).toMatchObject({
    isFinal: false,
    products: [{ fromPlans: 1000, fromOrders: 1000 }],
  });
  const confirm = (change: object = {}, browser = ops) =>
    browser.post('/admin/supply-plans', {
      date: day(2),
      slotId: stock.slotId,
      version: 0,
      bufferPercent: 5,
      adjustments: [],
      ...change,
    });
  expect((await confirm()).status).toBe(409);
  afterCutoff(day(2));
  // The cutoff has passed, but the plan has not become an order yet.
  expect((await confirm()).status).toBe(409);
  await shop.runJobs();
  expect((await confirm({}, support)).status).toBe(403);
  const adjustments = [{ productId: stock.productId, ml: 400, reason: 'Spillage expected' }];
  expect((await confirm({ adjustments })).status).toBe(201);
  expect((await confirm({ adjustments })).status).toBe(409);
  expect((await slotOf()).supplyPlan).toMatchObject({
    version: 1,
    lines: [{ amount: 2000, adjustmentMl: 400, milkMl: 2500, reason: 'Spillage expected' }],
  });

  await shop.owner.post(`/admin/orders/${order.id}/cancel`, { reason: 'Customer moved' });
  const changed = await slotOf();
  expect(changed.products[0]).toMatchObject({ fromPlans: 1000, fromOrders: 0 });
  expect(changed.supplyPlan.lines[0].amount).toBe(2000);
  expect((await confirm({ version: 1 })).status).toBe(201);
  expect((await slotOf()).supplyPlan).toMatchObject({ version: 2, lines: [{ milkMl: 1050 }] });
  expect(plan.status).toBe('ACTIVE');
});

it('counts a plan delivery as a sale, and added money only as held', async () => {
  const at = day(2);
  const sales = async () => (await shop.owner.get(`/admin/sales?from=${day(0)}&to=${at}`)).body;
  const before = await sales();
  await setUp({ money: 50000 });
  const added = await sales();
  expect(added.salesPaise).toBe(before.salesPaise);
  expect(added.balancesPaise - before.balancesPaise).toBe(50000);
  afterCutoff(at);
  const quiet = await t.prisma.subscriptionDelivery.count({
    where: { status: 'PLANNED', cutoffAt: { lte: new Date(`${day(1)}T15:31:00Z`) } },
  });
  await shop.runJobs();
  const after = await sales();
  expect(quiet).toBeGreaterThan(0);
  const charged = after.salesPaise - added.salesPaise;
  expect(charged).toBeGreaterThanOrEqual(7000);
  expect(added.balancesPaise - after.balancesPaise).toBe(charged);
});
