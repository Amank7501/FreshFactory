import { randomUUID } from 'node:crypto';
import {
  addDays,
  businessDate,
  type Batch,
  type BulkStock,
  type FillResult,
  type Material,
  type PackStock,
  type ProductionPlan,
  type StockChange,
  type StockOverview,
} from '@freshfactory/contracts';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { openShop, type Shop } from './shop.js';
import { startTestApp, type Browser, type TestApp } from './support.js';

type Stock = Awaited<ReturnType<Shop['createStock']>>;

let t: TestApp;
let shop: Shop;
let manager: Browser;
let qc: Browser;
const today = businessDate(new Date());

const ok = <T>(response: { status: number; text: string; body: unknown }, status = 200): T => {
  expect(response.status, response.text).toBe(status);
  return response.body as T;
};
const halves = ({ productId, half }: Stock) => ({ productId, variantId: half, size: 500 });

/** A paid order for two half-litre packs, due on the given day. */
async function orderFor(stock: Stock, date = today) {
  const { browser, order } = await shop.placeOrder(stock);
  await shop.pay(browser, order.id);
  await t.prisma.customerOrder.update({
    where: { id: order.id },
    data: { deliveryDate: new Date(date), cutoffAt: new Date(Date.now() - 3_600_000) },
  });
  return order;
}
const fill = async (date = today) =>
  ok<FillResult>(await manager.post('/admin/stock/fill-orders', { date }));
const missingOf = (result: FillResult, stock: Stock) =>
  result.missing.find(({ packId }) => packId === stock.half)?.missing ?? 0;
const packsOf = async (orderId: string) =>
  ok<{ items: { id: string; quantity: number }[]; withoutBatch: number }>(
    await manager.get(`/admin/orders/${orderId}/packs`),
  );
const change = (source: string, id: string, kind: string, quantity: number, more: object = {}) =>
  qc.post('/admin/stock/changes', {
    requestKey: randomUUID(),
    source,
    id,
    kind,
    quantity,
    reason: 'Checked by hand',
    ...more,
  });
const stockOf = async (id: string) =>
  ok<PackStock>(await qc.get('/admin/stock/packs')).packs.find((pack) => pack.id === id);
const move = async (id: string, from: string, to: string, reason?: string) =>
  ok<{ changed: number }>(
    await manager.post('/admin/orders/status', { orderIds: [id], from, to, reason }),
  ).changed;

beforeAll(async () => {
  t = await startTestApp();
  shop = await openShop(t);
  manager = (await t.signInStaff('OPERATIONS_MANAGER')).browser;
  qc = (await t.signInStaff('QC_OPERATOR')).browser;
});
afterAll(() => t.app.close());

describe('filling orders', () => {
  it('uses the packs that expire first and the oldest order first, and names what is missing', async () => {
    const stock = await shop.createStock();
    const late = await shop.makePacks(halves(stock), 1, { useBy: addDays(today, 9) });
    const soon = await shop.makePacks(halves(stock), 3, { useBy: addDays(today, 1) });
    const waiting = await shop.makePacks(halves(stock), 9, { released: false });
    const expired = await shop.makePacks(halves(stock), 9, {
      packedOn: addDays(today, -5),
      useBy: addDays(today, -1),
    });
    const orders = [await orderFor(stock), await orderFor(stock), await orderFor(stock)];
    expect(missingOf(await fill(), stock)).toBe(2);

    const [first, second, third] = await Promise.all(orders.map(({ id }) => packsOf(id)));
    expect(first!.items).toMatchObject([{ id: soon.id, quantity: 2 }]);
    expect(second!.items.map((item) => item.id).sort()).toEqual([late.id, soon.id].sort());
    expect(third).toMatchObject({ items: [], withoutBatch: 2 });
    expect(await stockOf(soon.id)).toMatchObject({ inStock: 3, promised: 3, free: 0 });
    expect(await stockOf(waiting.id)).toMatchObject({ inStock: 9, free: 0 });
    expect(await stockOf(expired.id)).toMatchObject({ inStock: 9, free: 0, isExpired: true });
  });

  it('never uses the same pack twice when two people press the button', async () => {
    const stock = await shop.createStock();
    await shop.makePacks(halves(stock), 5);
    for (let i = 0; i < 3; i++) await orderFor(stock);
    await Promise.all([fill(), fill(), fill()]);
    const links = await t.prisma.orderItemPack.findMany({
      where: { packBatch: { variantId: stock.half } },
    });
    expect(links.reduce((sum, link) => sum + link.quantity, 0)).toBe(5);
    expect(missingOf(await fill(), stock)).toBe(1);
  });

  it('counts delivered packs as gone, and packs of a cancelled order as free', async () => {
    const stock = await shop.createStock();
    const packs = await shop.makePacks(halves(stock), 5);
    const [first, second] = [await orderFor(stock), await orderFor(stock)];
    await fill();
    await move(first.id, 'CONFIRMED', 'PREPARING');
    expect(await move(first.id, 'PREPARING', 'PACKED')).toBe(1);
    expect(await stockOf(packs.id)).toMatchObject({ inStock: 5, promised: 4, free: 1 });
    await move(first.id, 'PACKED', 'DELIVERED');
    expect(await stockOf(packs.id)).toMatchObject({ inStock: 3, promised: 2, free: 1 });
    ok(await shop.owner.post(`/admin/orders/${second.id}/cancel`, { reason: 'Moved away' }));
    expect(await stockOf(packs.id)).toMatchObject({ inStock: 3, promised: 0, free: 3 });
  });
});

describe('writing off', () => {
  it('takes only what is free, once per request, and can be put back', async () => {
    const stock = await shop.createStock();
    const packs = await shop.makePacks(halves(stock), 5);
    await orderFor(stock);
    await fill();
    expect((await change('PACKS', packs.id, 'DAMAGED', 4)).status).toBe(409);
    const requestKey = randomUUID();
    const both = await Promise.all(
      [1, 2].map(() => change('PACKS', packs.id, 'DAMAGED', 2, { requestKey })),
    );
    expect(both.map((r) => r.status)).toEqual([204, 204]);
    expect(await stockOf(packs.id)).toMatchObject({ inStock: 3, free: 1, removed: 2 });
    const race = await Promise.all([1, 2].map(() => change('PACKS', packs.id, 'MISSING', 1)));
    expect(race.map((r) => r.status).sort()).toEqual([204, 409]);
    expect((await change('PACKS', packs.id, 'PUT_BACK', 4)).status).toBe(409);
    ok(await change('PACKS', packs.id, 'PUT_BACK', 1), 204);
    expect(await stockOf(packs.id)).toMatchObject({ inStock: 3, free: 1, removed: 2 });

    const { items } = ok<{ items: StockChange[] }>(
      await qc.get(`/admin/stock/changes?from=${today}&to=${today}`),
    );
    const own = items.filter((item) => item.number === packs.number);
    expect(own.map(({ kind, packs, quantity }) => [kind, packs, quantity])).toEqual([
      ['PUT_BACK', -1, -500],
      ['MISSING', 1, 500],
      ['DAMAGED', 2, 1000],
    ]);
    // This is where packs that were written off completely can still be put back.
    expect(own[0]).toMatchObject({ sourceId: packs.id, removed: 2 });
    const audit = await t.prisma.auditEvent.findMany({ where: { entityId: packs.id } });
    expect(audit.map((event) => event.action)).toContain('stock.written_off');
    await expect(t.prisma.stockChange.deleteMany({})).rejects.toThrow(/append-only/);
  });

  it('also covers milk and product that is not packed', async () => {
    const stock = await shop.createStock();
    const { batchId, milkId } = await shop.makePacks(halves(stock), 4, { output: 3000 });
    const bulk = async () => ok<BulkStock>(await qc.get('/admin/stock/bulk'));
    expect((await bulk()).batches.find(({ id }) => id === batchId)).toMatchObject({ left: 1000 });
    expect((await change('BATCH', batchId, 'LOSS', 1001)).status).toBe(409);
    ok(await change('BATCH', batchId, 'LOSS', 700), 204);
    expect((await bulk()).batches.find(({ id }) => id === batchId)).toMatchObject({ left: 300 });
    const more = {
      requestKey: randomUUID(),
      packId: stock.half,
      packs: 1,
      packedOn: today,
      useBy: null,
    };
    expect((await manager.post(`/admin/batches/${batchId}/packs`, more)).status).toBe(409);
    // All of this milk went into the batch.
    expect((await change('MILK', milkId, 'DAMAGED', 1)).status).toBe(409);
  });

  it('is limited by the database as well', async () => {
    const stock = await shop.createStock();
    const { id: packBatchId } = await shop.makePacks(halves(stock), 2);
    const staff = await t.prisma.staff.findFirstOrThrow();
    const write = (kind: 'DAMAGED' | 'PUT_BACK', quantity: number) =>
      t.prisma.stockChange.create({
        data: {
          requestKey: randomUUID(),
          packBatchId,
          kind,
          quantity,
          reason: 'Test',
          staffId: staff.id,
          at: new Date(),
        },
      });
    await expect(write('DAMAGED', 3)).rejects.toThrow(/more is written off/);
    await expect(write('PUT_BACK', -1)).rejects.toThrow(/more is put back/);
    await write('DAMAGED', 1);
    const order = await orderFor(stock);
    const { id: orderItemId } = await t.prisma.orderItem.findFirstOrThrow({
      where: { orderId: order.id },
    });
    await expect(
      t.prisma.orderItemPack.create({ data: { orderItemId, packBatchId, quantity: 2 } }),
    ).rejects.toThrow(/more packs/);
    await move(order.id, 'CONFIRMED', 'PREPARING');
    await expect(
      t.prisma.customerOrder.update({ where: { id: order.id }, data: { status: 'PACKED' } }),
    ).rejects.toThrow(/needs released packs/);
  });
});

describe('materials', () => {
  const newMaterial = async (warnBelow = 0) => {
    const name = `Sugar ${randomUUID()}`;
    ok(await manager.post('/admin/materials', { name, unit: 'G', warnBelow, active: true }), 204);
    return findMaterial(name);
  };
  const findMaterial = async (name: string) =>
    ok<{ items: Material[] }>(await qc.get('/admin/materials')).items.find(
      (item) => item.name === name,
    )!;
  const receive = async (material: Material, quantity: number, more: object = {}) => {
    const body = {
      requestKey: randomUUID(),
      supplier: 'Sweet Traders',
      supplierLot: 'S-1',
      receivedOn: today,
      useBy: null,
      quantity,
      placeId: null,
      ...more,
    };
    ok(await qc.post(`/admin/materials/${material.id}/lots`, body), 204);
    return findMaterial(material.name);
  };

  it('are received by lot, used in batches and never used twice', async () => {
    const stock = await shop.createStock();
    let sugar = await newMaterial(500);
    expect(sugar).toMatchObject({ left: 0, isLow: true });
    expect((await qc.post('/admin/materials', { ...sugar, name: 'Other' })).status).toBe(403);
    sugar = await receive(sugar, 1000);
    expect(sugar).toMatchObject({ left: 1000, isLow: false });
    const lot = sugar.lots[0]!;
    const packs = await shop.makePacks(halves(stock), 2);
    const other = await shop.makePacks(halves(stock), 2);
    const set = (batchId: string, quantity: number, version = 1, reason?: string) =>
      manager.put(`/admin/batches/${batchId}/inputs`, {
        version,
        materials: [{ lotId: lot.id, quantity }],
        byProducts: [{ name: 'Cream', quantity: 200, unit: 'ML', outcome: 'Sold' }],
        reason,
      });
    const both = await Promise.all([set(packs.batchId, 700), set(other.batchId, 700)]);
    expect(both.map((r) => r.status).sort()).toEqual([200, 409]);
    const batch = ok<Batch>(both.find((r) => r.status === 200)!);
    expect(batch).toMatchObject({
      materials: [{ number: lot.number, quantity: 700, available: 1000 }],
      byProducts: [{ name: 'Cream', outcome: 'Sold' }],
    });
    // Released packs need a new decision after their materials change.
    expect(batch.packs[0]!.status).toBe('HELD');
    expect((await set(batch.id, 600, batch.version)).status).toBe(400);
    ok(await set(batch.id, 600, batch.version, 'Weighed again'));
    expect((await change('MATERIAL', lot.id, 'DAMAGED', 401)).status).toBe(409);
    ok(await change('MATERIAL', lot.id, 'DAMAGED', 100), 204);
    expect(await findMaterial(sugar.name)).toMatchObject({ left: 300, isLow: true });
    const { batches } = ok<{ batches: { id: string }[] }>(
      await qc.get(`/admin/trace?number=${lot.number}`),
    );
    expect(batches.map(({ id }) => id)).toEqual([batch.id]);
  });

  it('cannot be used after their use-by date', async () => {
    const stock = await shop.createStock();
    const old = addDays(today, -10);
    const milk = await receive(await newMaterial(), 500, { receivedOn: old, useBy: old });
    expect(milk).toMatchObject({ left: 0, lots: [{ left: 500, isExpired: true }] });
    const { batchId } = await shop.makePacks(halves(stock), 2);
    const refused = await manager.put(`/admin/batches/${batchId}/inputs`, {
      version: 1,
      materials: [{ lotId: milk.lots[0]!.id, quantity: 1 }],
      byProducts: [],
    });
    expect(refused.body.error.message).toContain('had expired');
  });

  it('and milk are planned from what orders still need', async () => {
    const stock = await shop.createStock();
    const sugar = await newMaterial();
    const recipe = {
      lines: [
        { materialId: sugar.id, packId: null, quantity: 80_000 },
        { materialId: sugar.id, packId: stock.half, quantity: 1000 },
      ],
    };
    expect((await qc.put(`/admin/recipes/${stock.productId}`, recipe)).status).toBe(403);
    ok(await manager.put(`/admin/recipes/${stock.productId}`, recipe), 204);
    const tomorrow = addDays(today, 1);
    await shop.makePacks(halves(stock), 1, { useBy: today });
    await shop.makePacks(halves(stock), 6, { released: false });
    await orderFor(stock);
    await orderFor(stock, tomorrow);

    const plan = ok<ProductionPlan>(await qc.get('/admin/stock/plan'));
    const line = plan.packs.find((pack) => pack.packId === stock.half)!;
    expect(line).toMatchObject({ free: 1, waiting: 6, toMake: 3 });
    expect(line.days.slice(0, 2)).toEqual([
      { needed: 2, missing: 1 },
      { needed: 2, missing: 2 },
    ]);
    // 1.5 litres need 120 g, and three packs need 3 g.
    expect(plan.materials.find(({ id }) => id === sugar.id)).toMatchObject({
      needed: 123,
      left: 0,
    });
    expect(plan.milk.unknown).toContain(`Milk ${stock.pincode}`);
    const { missing } = ok<StockOverview>(await qc.get('/admin/stock/overview'));
    expect(missing.filter(({ packId }) => packId === stock.half)).toMatchObject([
      { date: today, missing: 1 },
      { date: tomorrow, missing: 2 },
    ]);
  });
});

it('packs have a storage place', async () => {
  const stock = await shop.createStock();
  const { id } = await shop.makePacks(halves(stock), 2);
  const place = { name: `Cold room ${randomUUID()}`, active: true };
  expect((await qc.post('/admin/storage-places', place)).status).toBe(403);
  ok(await manager.post('/admin/storage-places', place), 204);
  expect((await manager.post('/admin/storage-places', place)).status).toBe(409);
  const { places } = ok<PackStock>(await qc.get('/admin/stock/packs'));
  const placeId = places.find(({ name }) => name === place.name)!.id;
  ok(await qc.put(`/admin/stock/packs/${id}/place`, { placeId }), 204);
  expect(await stockOf(id)).toMatchObject({ placeName: place.name });
});
