import { randomUUID } from 'node:crypto';
import {
  addDays,
  businessDate,
  type Batch,
  type BatchLinks,
  type Collection,
  type Recall,
  type Trace,
} from '@freshfactory/contracts';
import request from 'supertest';
import sharp from 'sharp';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { openShop, type Shop } from './shop.js';
import { startTestApp, type Browser, type TestApp } from './support.js';

type Stock = Awaited<ReturnType<Shop['createStock']>>;

let t: TestApp;
let shop: Shop;
let owner: Browser;
let manager: Browser;
let qc: Browser;
let farmerId: string;
let processorId: string;
const today = businessDate(new Date());
const yesterday = addDays(today, -1);

const rule = {
  minHeatTemperature: 700,
  minHoldSeconds: 20,
  maxCoolTemperature: 50,
  shelfLifeDays: 5,
};
const processor = {
  name: `Test Dairy ${randomUUID()}`,
  address: 'Plot 1, Bengaluru',
  licenceNumber: 'LIC-1',
  licenceExpiresOn: addDays(today, 200),
  contactName: 'Kiran',
  phone: '9876501234',
  active: true,
};

const ok = <T>(response: { status: number; text: string; body: unknown }, status = 200): T => {
  expect(response.status, response.text).toBe(status);
  return response.body as T;
};

/** A product with rules and one required test of its own, so other test files are not affected. */
async function newStock() {
  const stock = await shop.createStock();
  ok(await owner.put(`/admin/process-rules/${stock.productId}`, rule), 204);
  const name = `Acidity ${stock.pincode}`;
  const test = {
    name,
    stage: 'BATCH',
    kind: 'NUMBER',
    unit: '%',
    method: 'Titration',
    min: null,
    max: 150,
    required: true,
    active: true,
    productId: stock.productId,
  };
  ok(await owner.post('/admin/quality-tests', test), 204);
  const { tests } = ok<{ tests: { id: string; name: string }[] }>(
    await qc.get('/admin/quality-settings'),
  );
  return { ...stock, testId: tests.find((row) => row.name === name)!.id };
}
type NewStock = Awaited<ReturnType<typeof newStock>>;

async function recordMilk(quantityMl = 10_000, farmer = farmerId): Promise<Collection> {
  return ok(
    await manager.post('/admin/collections', {
      requestKey: randomUUID(),
      farmerId: farmer,
      session: 'MORNING',
      date: yesterday,
      minute: 390,
      quantityMl,
      place: 'Village',
      temperature: 60,
      fat: 420,
      snf: 840,
      forDate: today,
    }),
    201,
  );
}
const decideMilk = (milk: Collection, decision: string, reason?: string) =>
  qc.post(`/admin/collections/${milk.id}/decision`, { version: milk.version, decision, reason });
const accept = async (milk: Collection) => ok<Collection>(await decideMilk(milk, 'ACCEPTED'));

const batchBody = (stock: Stock, milk: [Collection, number][], change: object = {}) => ({
  requestKey: randomUUID(),
  productId: stock.productId,
  processorId,
  reference: '',
  operator: 'Kiran Rao',
  date: yesterday,
  minute: 600,
  heatTemperature: 720,
  holdSeconds: 30,
  coolTemperature: 40,
  output: 10_000,
  notes: '',
  milk: milk.map(([{ id: collectionId }, quantityMl]) => ({ collectionId, quantityMl })),
  ...change,
});
const newBatch = async (stock: Stock, milk: [Collection, number][], change: object = {}) =>
  ok<Batch>(await manager.post('/admin/batches', batchBody(stock, milk, change)), 201);
const correction = (batch: Batch, change: object) => ({
  productId: batch.product.id,
  processorId: batch.processorId,
  reference: batch.reference,
  operator: batch.operator,
  date: batch.date,
  minute: batch.minute,
  heatTemperature: batch.heatTemperature,
  holdSeconds: batch.holdSeconds,
  coolTemperature: batch.coolTemperature,
  output: batch.output,
  notes: batch.notes,
  milk: batch.milk.map(({ collectionId, quantityMl }) => ({ collectionId, quantityMl })),
  version: batch.version,
  ...change,
});
const packBody = (packId: string, packs: number, change: object = {}) => ({
  requestKey: randomUUID(),
  packId,
  packs,
  packedOn: yesterday,
  useBy: null,
  ...change,
});
const result = (testId: string, value: number, reason?: string) => ({
  requestKey: randomUUID(),
  testId,
  value,
  date: yesterday,
  minute: 700,
  tester: 'Lab person',
  reason,
});
const addResult = (batch: { id: string }, body: object) =>
  manager.post(`/admin/batches/${batch.id}/results`, body);
const read = async (id: string) => ok<Batch>(await qc.get(`/admin/batches/${id}`));
const problemsOf = (batch: Batch, at = 0) => batch.packs[at]!.checks.flatMap((c) => c.problems);
const decide = (browser: Browser, batch: Batch, decision: string, reason?: string, at = 0) =>
  browser.post(`/admin/pack-batches/${batch.packs[at]!.id}/decision`, {
    decision,
    version: batch.packs[at]!.version,
    reason,
  });

/** A batch with packs that may be released. */
async function readyBatch(stock: NewStock, milk?: [Collection, number][], packs = 10) {
  const batch = await newBatch(stock, milk ?? [[await accept(await recordMilk()), 5000]]);
  ok(await addResult(batch, result(stock.testId, 140)), 204);
  return ok<Batch>(
    await manager.post(`/admin/batches/${batch.id}/packs`, packBody(stock.half, packs)),
    201,
  );
}
const released = async (...args: Parameters<typeof readyBatch>) =>
  ok<Batch>(await decide(qc, await readyBatch(...args), 'RELEASED'));

/** A paid order that is delivered tomorrow, for two packs of half a litre. */
async function orderFor(stock: Stock, customer?: Awaited<ReturnType<TestApp['readyCustomer']>>) {
  const who = customer ?? (await t.readyCustomer(stock.pincode));
  const order = ok<{ id: string; number: string }>(
    await who.browser.post('/orders', shop.orderBody(stock, who.addressId)),
    201,
  );
  await shop.pay(who.browser, order.id);
  await t.prisma.customerOrder.update({
    where: { id: order.id },
    data: { deliveryDate: new Date(today), cutoffAt: new Date(Date.now() - 3_600_000) },
  });
  return { ...order, ...who };
}
const link = (stock: Stock, batch: Batch, at = 0) =>
  manager.post('/admin/batch-links', {
    date: today,
    slotId: stock.slotId,
    packBatchId: batch.packs[at]!.id,
  });
const move = async (id: string, from: string, to: string, reason?: string) =>
  ok<{ changed: number; problems: object[]; warnings: { message: string }[] }>(
    await manager.post('/admin/orders/status', { orderIds: [id], from, to, reason }),
  );
const trace = async (browser: Browser, number: string) =>
  ok<Trace>(await browser.get(`/admin/trace?number=${encodeURIComponent(number)}`));

beforeAll(async () => {
  t = await startTestApp();
  shop = await openShop(t);
  ({ owner } = shop);
  manager = (await t.signInStaff('OPERATIONS_MANAGER')).browser;
  qc = (await t.signInStaff('QC_OPERATOR')).browser;
  ok(
    await owner.put('/admin/collection-settings', {
      maxTemperature: 80,
      minFat: 320,
      maxFat: 800,
      minSnf: 830,
      maxSnf: 950,
      periodDays: 10,
      documentWarningDays: 30,
    }),
  );
  const farmer = {
    name: 'Ravi Kumar',
    phone: '9876501234',
    location: 'Hosahalli',
    cows: 6,
    buffaloes: 0,
    dailySupplyMl: null,
    agreementFrom: null,
    agreementUntil: null,
    active: true,
  };
  farmerId = ok<{ id: string }>(await manager.post('/admin/farmers', farmer), 201).id;
  ok(await owner.post('/admin/processors', processor), 204);
  const { processors } = ok<{ processors: { id: string; name: string }[] }>(
    await qc.get('/admin/quality-settings'),
  );
  processorId = processors.find(({ name }) => name === processor.name)!.id;
});
afterAll(() => t.app.close());

describe('quality settings', () => {
  it('are changed by an Owner/Admin only, without personal details in the audit log', async () => {
    const path = `/admin/processors/${processorId}`;
    expect((await manager.put(path, processor)).status).toBe(403);
    ok(
      await owner.put(path, { ...processor, contactName: 'Somebody Else', phone: '9876599999' }),
      204,
    );
    ok(await owner.put(path, processor), 204);
    const events = await t.prisma.auditEvent.findMany({ where: { entityId: processorId } });
    expect(events.map((e) => e.action)).toEqual([
      'processor.created',
      'processor.updated',
      'processor.updated',
    ]);
    expect(JSON.stringify(events.map((e) => [e.before, e.after]))).not.toMatch(/Somebody|98765/);
  });

  it('keep the kind of a test', async () => {
    const { testId } = await newStock();
    const change = { name: 'x', method: 'y', min: null, max: null, required: true, active: true };
    expect((await owner.put(`/admin/quality-tests/${testId}`, change)).status).toBe(400);
  });
});

describe('milk tests', () => {
  it('stop milk from being accepted until each required one is passed', async () => {
    const name = `Added water ${randomUUID()}`;
    const definition = {
      name,
      method: 'Strip',
      min: null,
      max: null,
      required: true,
      active: true,
    };
    const milk = await recordMilk();
    ok(
      await owner.post('/admin/quality-tests', {
        ...definition,
        stage: 'MILK',
        kind: 'PASS_FAIL',
        productId: null,
      }),
      204,
    );
    const { id: testId } = await t.prisma.qualityTest.findFirstOrThrow({ where: { name } });
    try {
      expect((await decideMilk(milk, 'ACCEPTED')).body.error.message).toBe(
        `${name} is not tested yet.`,
      );
      const add = (passed: boolean | null, reason?: string) =>
        qc.post(`/admin/collections/${milk.id}/results`, {
          ...result(testId, 0, reason),
          value: null,
          passed,
        });
      expect((await add(null)).status).toBe(400);
      ok(await add(false), 204);
      expect((await decideMilk(milk, 'ACCEPTED')).body.error.message).toBe(`${name} failed.`);
      expect((await add(true)).status).toBe(400);
      ok(await add(true, 'Used a wrong strip'), 204);
      await accept(milk);
      const { results } = (await qc.get(`/admin/collections/${milk.id}/quality`)).body;
      expect(results.map((r: { passed: boolean }) => r.passed)).toEqual([false, true]);
    } finally {
      ok(await owner.put(`/admin/quality-tests/${testId}`, { ...definition, active: false }), 204);
    }
  });
});

describe('batches', () => {
  it('use only accepted milk, and never more than was collected', async () => {
    const stock = await newStock();
    const waiting = await recordMilk();
    const send = (milk: [Collection, number][], change?: object) =>
      manager.post('/admin/batches', batchBody(stock, milk, change));
    expect((await send([[waiting, 1000]])).status).toBe(409);
    const milk = await accept(waiting);
    expect((await send([])).status).toBe(422);
    expect((await send([[milk, 10_001]])).status).toBe(409);
    expect((await send([[milk, 1000]], { date: addDays(yesterday, -1) })).status).toBe(400);
    expect((await send([[milk, 1000]], { date: addDays(today, 1) })).status).toBe(400);

    // Two people cannot use the same milk at the same time.
    const both = await Promise.all([send([[milk, 6000]]), send([[milk, 6000]])]);
    expect(both.map((r) => r.status).sort()).toEqual([201, 409]);
    const usable = (await qc.get('/admin/batches/usable-milk')).body.items;
    expect(usable.find((m: { id: string }) => m.id === milk.id).leftMl).toBe(4000);
  });

  it('are saved once, however often the same form is sent', async () => {
    const stock = await newStock();
    const body = batchBody(stock, [[await accept(await recordMilk()), 1000]]);
    const saved = await Promise.all([1, 2, 3].map(() => manager.post('/admin/batches', body)));
    expect(new Set(saved.map((r) => r.body.id)).size).toBe(1);
  });

  it('cannot hold more in packs than they produced, or last longer than allowed', async () => {
    const stock = await newStock();
    const milk = await accept(await recordMilk());
    const batch = await newBatch(stock, [[milk, 5000]], { output: null });
    const path = `/admin/batches/${batch.id}/packs`;
    expect((await manager.post(path, packBody(stock.half, 1))).status).toBe(409);
    const full = ok<Batch>(
      await manager.put(`/admin/batches/${batch.id}`, correction(batch, { output: 5000 })),
    );
    expect((await manager.post(path, packBody(stock.half, 11))).status).toBe(409);
    const add = (change: object) => manager.post(path, packBody(stock.half, 4, change));
    expect((await add({ useBy: addDays(yesterday, 6) })).status).toBe(400);
    expect((await add({ useBy: addDays(yesterday, 4) })).status).toBe(400);
    expect((await add({ packedOn: addDays(today, 1) })).status).toBe(400);
    const { packs } = ok<Batch>(await add({ code: 'A1' }), 201);
    expect(packs[0]).toMatchObject({ code: 'A1', status: 'WAITING', useBy: addDays(yesterday, 5) });
    const less = correction(full, { output: 1999, reason: 'Counted again' });
    expect((await manager.put(`/admin/batches/${batch.id}`, less)).status).toBe(409);
  });
});

describe('release', () => {
  it('needs every record', async () => {
    const stock = await newStock();
    const milk = await accept(await recordMilk());
    let batch = await newBatch(stock, [[milk, 5000]], { heatTemperature: null, holdSeconds: 10 });
    batch = ok(
      await manager.post(`/admin/batches/${batch.id}/packs`, packBody(stock.half, 5)),
      201,
    );
    expect(problemsOf(batch)).toEqual([
      'The heating temperature is missing.',
      'It was heated for 10 seconds. The shortest allowed is 20.',
      `Acidity ${stock.pincode} is not tested yet.`,
    ]);
    expect((await decide(qc, batch, 'RELEASED')).status).toBe(409);
    expect((await decide(manager, batch, 'RELEASED')).status).toBe(403);

    // Filling in what is missing needs no reason, but changing a value does.
    const path = `/admin/batches/${batch.id}`;
    batch = ok(await manager.put(path, correction(batch, { heatTemperature: 700 })));
    expect((await manager.put(path, correction(batch, { holdSeconds: 20 }))).status).toBe(400);
    batch = ok(
      await manager.put(path, correction(batch, { holdSeconds: 20, reason: 'Read it wrongly' })),
    );
    ok(await addResult(batch, result(stock.testId, 150)), 204);
    batch = await read(batch.id);
    expect(problemsOf(batch)).toEqual([]);
    const both = await Promise.all([
      decide(qc, batch, 'RELEASED'),
      decide(qc, batch, 'REJECTED', 'Bad seal'),
    ]);
    expect(both.map((r) => r.status).sort()).toEqual([200, 409]);
  });

  it('keeps a copy of the limits, and stops on an expired licence or missing rules', async () => {
    const stock = await newStock();
    const batch = await released(stock);
    const event = batch.events.find((e) => e.type === 'RELEASED')!;
    expect(event.after).toMatchObject({ ...rule, tests: [{ max: 150 }] });

    const next = await readyBatch(stock);
    const path = `/admin/processors/${processorId}`;
    ok(await owner.put(path, { ...processor, licenceExpiresOn: addDays(yesterday, -1) }), 204);
    try {
      expect(problemsOf(await read(next.id))).toEqual(['It had expired on the processing date.']);
      expect((await decide(qc, next, 'RELEASED')).status).toBe(409);
    } finally {
      ok(await owner.put(path, processor), 204);
    }
    await t.prisma.processRule.delete({ where: { productId: stock.productId } });
    expect((await decide(owner, next, 'RELEASED')).status).toBe(409);
  });

  it('after a failed test is for the Owner/Admin only', async () => {
    const stock = await newStock();
    const batch = await released(stock);
    expect((await addResult(batch, result(stock.testId, 151))).status).toBe(400);
    ok(await addResult(batch, result(stock.testId, 151, 'Customer said it was sour')), 204);
    let now = await read(batch.id);
    expect(now.packs[0]!.status).toBe('HELD');
    expect(problemsOf(now)).toEqual([`Acidity ${stock.pincode} failed.`]);
    ok(await addResult(batch, result(stock.testId, 140, 'New sample')), 204);
    now = await read(batch.id);
    expect(now.needsOwner).toBe(true);
    expect((await decide(qc, now, 'RELEASED', 'It is fine now')).status).toBe(403);
    expect((await decide(owner, now, 'RELEASED')).status).toBe(400);
    ok(await decide(owner, now, 'RELEASED', 'Checked both samples'));
    expect(now.results.map((r) => r.value)).toEqual([140, 151, 140]);
  });

  it('is undone by any correction of the batch or its packs', async () => {
    const stock = await newStock();
    let batch = await released(stock);
    const path = `/admin/batches/${batch.id}`;
    batch = ok(await manager.put(path, correction(batch, { notes: 'x', reason: 'Remark' })));
    expect(batch.packs[0]!.status).toBe('RELEASED');
    batch = ok(await manager.put(path, correction(batch, { minute: 610, reason: 'Wrong time' })));
    expect(batch.packs[0]!.status).toBe('HELD');
    expect(batch.events.filter((e) => e.type === 'CORRECTED')[1]).toMatchObject({
      before: { minute: 600 },
      after: { minute: 610 },
    });
    batch = ok(await decide(qc, batch, 'RELEASED', 'Checked again'));
    const pack = batch.packs[0]!;
    const change = {
      packs: 9,
      packedOn: pack.packedOn,
      useBy: pack.useBy,
      code: pack.code,
      version: pack.version,
      reason: 'One was damaged',
    };
    batch = ok(await manager.put(`/admin/pack-batches/${pack.id}`, change));
    expect(batch.packs[0]).toMatchObject({ status: 'HELD', packs: 9 });
    expect((await manager.put(`/admin/pack-batches/${pack.id}`, change)).status).toBe(409);
  });

  it('is undone in every batch that used milk which has a problem', async () => {
    const stock = await newStock();
    const shared = await accept(await recordMilk());
    const other = await accept(await recordMilk());
    const first = await released(stock, [[shared, 5000]]);
    const second = await released(stock, [
      [shared, 2000],
      [other, 3000],
    ]);
    const unrelated = await released(stock, [[other, 5000]]);
    ok(await decideMilk(shared, 'REJECTED', 'Smelled sour at the dairy'));
    for (const { id } of [first, second]) {
      const batch = await read(id);
      expect(batch.packs[0]!.status).toBe('HELD');
      expect(batch.events.at(-1)!.reason).toBe(`Milk ${shared.number} was rejected`);
      expect((await decide(owner, batch, 'RELEASED', 'Try anyway')).status).toBe(409);
    }
    expect((await read(unrelated.id)).packs[0]!.status).toBe('RELEASED');
  });
});

describe('packs in orders', () => {
  it('are filled once, and never more than were made or ordered', async () => {
    const stock = await newStock();
    const batch = await released(stock, undefined, 3);
    const waiting = await readyBatch(stock);
    const first = await orderFor(stock);
    const second = await orderFor(stock);
    expect((await link(stock, waiting)).status).toBe(409);
    const links = async () =>
      ok<BatchLinks>(await manager.get(`/admin/batch-links?date=${today}`)).slots.find(
        (s) => s.slotId === stock.slotId,
      )!.items[0]!;
    expect(await links()).toMatchObject({ total: 4, linked: [], choices: [{ quantity: 3 }] });

    const both = await Promise.all([link(stock, batch), link(stock, batch)]);
    expect(both.map((r) => r.status).sort()).toEqual([200, 409]);
    expect(both.find((r) => r.status === 200)!.body).toEqual({ linked: 3, stillMissing: 1 });
    expect(await links()).toMatchObject({ linked: [{ quantity: 3 }], choices: [] });
    const packsOf = async (id: string) => (await manager.get(`/admin/orders/${id}/packs`)).body;
    expect((await packsOf(first.id)).withoutBatch).toBe(0);
    expect((await packsOf(second.id)).withoutBatch).toBe(1);

    const more = ok<Batch>(await decide(qc, waiting, 'RELEASED'));
    expect(ok(await link(stock, more))).toEqual({ linked: 1, stillMissing: 0 });
    ok(
      await manager.post('/admin/batch-links/remove', {
        packBatchId: batch.packs[0]!.id,
        from: { orderId: first.id },
        reason: 'Wrong crate',
      }),
      204,
    );
    expect((await packsOf(first.id)).withoutBatch).toBe(2);
    const { events } = await read(batch.id);
    expect(events.at(-1)).toMatchObject({ type: 'UNLINKED', after: { orders: [first.number] } });
  });

  it('are freed by a cancelled order', async () => {
    const stock = await newStock();
    const batch = await released(stock, undefined, 2);
    const first = await orderFor(stock);
    ok(await link(stock, batch));
    ok(await owner.post(`/admin/orders/${first.id}/cancel`, { reason: 'Moved away' }));
    await orderFor(stock);
    expect(ok(await link(stock, batch))).toEqual({ linked: 2, stillMissing: 0 });
  });

  it('are needed, and must be released, before an order is packed', async () => {
    const stock = await newStock();
    const batch = await released(stock);
    const [plain, linked] = [await orderFor(stock), await orderFor(stock)];
    await move(plain.id, 'CONFIRMED', 'PREPARING');
    expect((await move(plain.id, 'PREPARING', 'PACKED')).problems).toEqual([
      {
        number: plain.number,
        message: '2 of its packs have no batch. Fill the orders from stock first.',
      },
    ]);
    ok(await link(stock, batch));
    expect((await move(plain.id, 'PREPARING', 'PACKED')).changed).toBe(1);
    const takeOut = {
      packBatchId: batch.packs[0]!.id,
      from: { orderId: plain.id },
      reason: 'Wrong crate',
    };
    expect((await manager.post('/admin/batch-links/remove', takeOut)).status).toBe(409);
    await move(linked.id, 'CONFIRMED', 'PREPARING');
    const pack = (await read(batch.id)).packs[0]!;
    ok(
      await qc.post(`/admin/pack-batches/${pack.id}/hold`, {
        version: pack.version,
        reason: 'Swollen packs',
      }),
    );
    expect(await move(linked.id, 'PREPARING', 'PACKED')).toMatchObject({
      changed: 0,
      problems: [{ number: linked.number }],
    });
    expect((await move(plain.id, 'PACKED', 'DELIVERED')).warnings).toHaveLength(1);
    const { body: overview } = await qc.get('/admin/batches/overview');
    expect(overview.blockedPacks).toContainEqual({ number: pack.number, status: 'HELD' });
  });
});

describe('tracing and recalls', () => {
  it('finds every affected order through mixed and split milk, and customers for the right roles', async () => {
    const stock = await newStock();
    const bad = await accept(await recordMilk());
    const good = await accept(await recordMilk());
    const mixed = await released(stock, [
      [bad, 4000],
      [good, 4000],
    ]);
    const split = await released(stock, [[bad, 6000]], 2);
    const customer = await t.readyCustomer(stock.pincode);
    const first = await orderFor(stock, customer);
    ok(await link(stock, split));
    const second = await orderFor(stock, customer);
    ok(await link(stock, mixed));
    const unlinked = await orderFor(stock);
    for (const { id } of [first, second]) {
      await move(id, 'CONFIRMED', 'PREPARING');
      await move(id, 'PREPARING', 'PACKED');
    }
    // Orders from before batches were needed can be packed without one.
    await t.prisma.customerOrder.update({ where: { id: unlinked.id }, data: { status: 'PACKED' } });

    const forward = await trace(manager, bad.number.toLowerCase());
    expect(forward.batches.map((b) => b.id).sort()).toEqual([mixed.id, split.id].sort());
    expect(forward.orders.map((o) => o.id).sort()).toEqual([first.id, second.id].sort());
    expect(forward.possibleOrders.map((o) => o.id)).toEqual([unlinked.id]);
    expect(forward.orders[0]!.customer).toMatchObject({ name: 'Asha Rao', email: customer.email });
    const back = await trace(manager, second.number);
    expect(back.milk.map((m) => m.id).sort()).toEqual([bad.id, good.id].sort());
    expect(back.orders).toHaveLength(1);
    expect((await trace(qc, split.packs[0]!.number)).orders.map((o) => o.customer)).toEqual([null]);
    expect((await qc.get('/admin/trace?number=NOTHING')).status).toBe(404);

    const start = { requestKey: randomUUID(), source: 'MILK', id: bad.id, reason: 'Test report' };
    const started = await Promise.all([
      qc.post('/admin/recalls', start),
      qc.post('/admin/recalls', start),
    ]);
    const recall = ok<Recall>(started[0]!, 201);
    expect(started[1]!.body.id).toBe(recall.id);
    expect(JSON.stringify(recall)).not.toContain(customer.email);
    expect(recall).toMatchObject({ open: true, customers: { affected: 1, withPossible: 2 } });
    expect(recall.packs.map((p) => p.status)).toEqual(['RECALLED', 'RECALLED']);
    expect((await link(stock, mixed)).status).toBe(409);
    expect((await decide(owner, await read(mixed.id), 'RELEASED', 'Try anyway')).status).toBe(409);
    const reuse = batchBody(stock, [[bad, 1]]);
    expect((await manager.post('/admin/batches', reuse)).status).toBe(409);
    const hide = { packBatchId: split.packs[0]!.id, from: { orderId: first.id }, reason: 'Hide' };
    expect((await manager.post('/admin/batch-links/remove', hide)).status).toBe(409);

    const path = `/admin/recalls/${recall.id}`;
    const message = {
      requestKey: randomUUID(),
      title: 'Please do not use this milk',
      text: 'We found a problem.',
      includePossible: false,
      customers: 1,
    };
    expect((await manager.post(`${path}/messages`, message)).status).toBe(403);
    expect((await owner.post(`${path}/messages`, { ...message, customers: 2 })).status).toBe(409);
    await Promise.all(
      [1, 2].map(async () => ok(await owner.post(`${path}/messages`, message), 204)),
    );
    const sent = await t.prisma.notification.findMany({ where: { title: message.title } });
    expect(sent).toHaveLength(1);
    expect(sent[0]!.text).toContain(first.number);
    expect(sent[0]!.text).toContain(second.number);
    expect(sent[0]!.nextEmailAt).not.toBeNull();

    const close = () => owner.post(`${path}/close`, { result: 'All packs are accounted for.' });
    expect((await close()).status).toBe(409);
    expect((await manager.post(`${path}/close`, { result: 'Done' })).status).toBe(403);
    for (const pack of recall.packs) {
      const count = (lost: number) =>
        qc.put(`${path}/packs/${pack.id}`, { kept: 0, destroyed: 2, lost });
      expect((await count(pack.packs)).status).toBe(409);
      ok(await count(pack.packs - 2), 204);
    }
    ok(await qc.post(`${path}/notes`, { text: 'Called both customers' }), 204);
    ok(await close(), 204);
    const closed = ok<Recall>(await owner.get(path));
    expect(closed).toMatchObject({ open: false, result: 'All packs are accounted for.' });
    expect(closed.events.map((e) => e.type)).toEqual([
      'STARTED',
      'MESSAGE',
      'COUNTED',
      'COUNTED',
      'NOTE',
      'CLOSED',
    ]);
    expect((await qc.post(`${path}/notes`, { text: 'Late' })).status).toBe(409);
    expect((await read(split.id)).packs[0]!.status).toBe('RECALLED');
  });

  it('starts from settled milk without touching the settlement', async () => {
    const farmer = ok<{ id: string }>(
      await manager.post('/admin/farmers', {
        name: 'Sita',
        phone: '9876501235',
        location: 'Village',
        cows: 1,
        buffaloes: 0,
        dailySupplyMl: null,
        agreementFrom: null,
        agreementUntil: null,
        active: true,
      }),
      201,
    );
    ok(
      await owner.put(`/admin/farmers/${farmer.id}/rates`, {
        startsOn: '2026-01-01',
        basePaise: 4000,
        standardFat: 400,
        standardSnf: 850,
        fatStepPaise: 0,
        snfStepPaise: 0,
      }),
    );
    const milk = await accept(await recordMilk(10_000, farmer.id));
    const batch = await released(await newStock(), [[milk, 5000]]);
    const period = { farmerId: farmer.id, from: yesterday, to: today };
    const { id, totalPaise } = ok<{ id: string; totalPaise: number }>(
      await manager.post('/admin/settlements', period),
      201,
    );
    ok(await owner.post(`/admin/settlements/${id}/approve`, { totalPaise }));
    const body = { requestKey: randomUUID(), source: 'MILK', id: milk.id, reason: 'Late report' };
    ok(await manager.post('/admin/recalls', body), 201);
    expect((await read(batch.id)).packs[0]!.status).toBe('RECALLED');
    expect((await owner.get(`/admin/settlements/${id}`)).body).toMatchObject({
      status: 'APPROVED',
      totalPaise: 40_000,
    });
  });

  it('lets an order that is not packed yet get other packs', async () => {
    const stock = await newStock();
    const batch = await released(stock, undefined, 2);
    const next = await released(stock);
    const order = await orderFor(stock);
    ok(await link(stock, batch));
    const pack = batch.packs[0]!;
    const body = { requestKey: randomUUID(), source: 'PACKS', id: pack.id, reason: 'Bad seal' };
    ok(await qc.post('/admin/recalls', body), 201);
    expect((await read(next.id)).packs[0]!.status).toBe('RELEASED');
    ok(
      await manager.post('/admin/batch-links/remove', {
        packBatchId: pack.id,
        from: { date: today, slotId: stock.slotId },
        reason: 'Recalled',
      }),
      204,
    );
    ok(await link(stock, next));
    await move(order.id, 'CONFIRMED', 'PREPARING');
    expect(await move(order.id, 'PREPARING', 'PACKED')).toMatchObject({ changed: 1, warnings: [] });
  });
});

describe('records', () => {
  it('keep lab reports private', async () => {
    const stock = await newStock();
    const batch = await readyBatch(stock);
    const image = await sharp({
      create: { width: 60, height: 40, channels: 3, background: '#fff' },
    })
      .png()
      .toBuffer();
    const { value, minute, reason, ...fields } = result(stock.testId, 145, 'With the report');
    const form = { ...fields, value: String(value), minute: String(minute), reason: reason! };
    const path = `/admin/batches/${batch.id}/results`;
    ok(await qc.upload(path, image, form), 204);
    const web = Buffer.from('<script>alert(1)</script>');
    const again = { ...form, requestKey: randomUUID() };
    expect((await qc.upload(path, web, again)).status).toBe(400);

    const { results } = await read(batch.id);
    expect(results.at(-1)).toMatchObject({ value: 145, hasReport: true });
    const report = `/admin/quality-results/${results.at(-1)!.id}/report`;
    const file = await manager.get(report);
    expect(file.headers).toMatchObject({
      'content-type': 'image/webp',
      'cache-control': 'private, no-store',
    });
    const support = (await t.signInStaff('SUPPORT')).browser;
    expect((await support.get(report)).status).toBe(403);
    const { fileKey } = await t.prisma.qualityResult.findUniqueOrThrow({
      where: { id: results.at(-1)!.id },
    });
    const open = await request(t.app.getHttpServer()).get(`/api/v1/media/${fileKey}`);
    expect(open.status).toBe(404);
  });

  it('are protected by the database itself', async () => {
    const stock = await newStock();
    const milk = await accept(await recordMilk());
    const batch = await released(stock, [[milk, 5000]], 2);
    const packId = batch.packs[0]!.id;
    const order = await orderFor(stock);
    const { prisma } = t;
    await expect(prisma.qualityResult.deleteMany({})).rejects.toThrow(/append-only/);
    await expect(prisma.batchEvent.updateMany({ data: { reason: 'x' } })).rejects.toThrow(
      /append-only/,
    );
    await expect(prisma.recallEvent.deleteMany({})).rejects.toThrow(/append-only/);

    const waiting = await recordMilk();
    const use = (collectionId: string, quantityMl: number) =>
      prisma.processingBatchMilk.create({ data: { batchId: batch.id, collectionId, quantityMl } });
    await expect(use(waiting.id, 1)).rejects.toThrow(/only accepted milk/);
    await expect(
      prisma.processingBatchMilk.updateMany({
        where: { batchId: batch.id },
        data: { quantityMl: 10_001 },
      }),
    ).rejects.toThrow(/more milk/);

    const item = await prisma.orderItem.findFirstOrThrow({ where: { orderId: order.id } });
    const put = (quantity: number) =>
      prisma.orderItemPack.create({
        data: { orderItemId: item.id, packBatchId: packId, quantity },
      });
    await expect(put(3)).rejects.toThrow(/more packs/);
    const pack = batch.packs[0]!;
    ok(await decide(qc, batch, 'REJECTED', 'Bad seal'));
    await expect(put(1)).rejects.toThrow(/only released packs/);
    await prisma.milkCollection.update({ where: { id: milk.id }, data: { status: 'HELD' } });
    await expect(
      prisma.packBatch.update({ where: { id: pack.id }, data: { status: 'RELEASED' } }),
    ).rejects.toThrow(/accepted milk/);
  });
});
