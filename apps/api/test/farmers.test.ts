import { randomUUID } from 'node:crypto';
import { addDays, businessDate, type Collection, type Settlement } from '@freshfactory/contracts';
import request from 'supertest';
import sharp from 'sharp';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { openShop } from './shop.js';
import { startTestApp, type Browser, type TestApp } from './support.js';

let t: TestApp;
let owner: Browser;
let ownerId: string;
let manager: Browser;
let qc: Browser;
const today = businessDate(new Date());
const yesterday = addDays(today, -1);

const limits = {
  maxTemperature: 80,
  minFat: 320,
  maxFat: 800,
  minSnf: 830,
  maxSnf: 950,
  periodDays: 10,
  documentWarningDays: 30,
};
const farmerInput = {
  name: 'Ravi Kumar',
  phone: '9876501234',
  farmName: 'Green Farm',
  location: 'Hosahalli village',
  cows: 6,
  buffaloes: 0,
  dailySupplyMl: 40_000,
  agreementFrom: null,
  agreementUntil: null,
  notes: '',
  active: true,
};
const rate = {
  startsOn: '2026-01-01',
  basePaise: 4000,
  standardFat: 400,
  standardSnf: 850,
  fatStepPaise: 50,
  snfStepPaise: 30,
};
const milk = {
  session: 'MORNING',
  date: yesterday,
  minute: 390,
  quantityMl: 10_000,
  place: 'Village centre',
  container: 'Can 4',
  temperature: 60,
  fat: 420,
  snf: 840,
  notes: '',
  forDate: today,
};

async function newFarmer(options: { rate?: boolean } = {}): Promise<string> {
  const { body, status } = await manager.post('/admin/farmers', farmerInput);
  expect(status).toBe(201);
  if (options.rate !== false) {
    expect((await owner.put(`/admin/farmers/${body.id}/rates`, rate)).status).toBe(200);
  }
  return body.id;
}
async function record(farmerId: string, change: object = {}): Promise<Collection> {
  const response = await manager.post('/admin/collections', {
    requestKey: randomUUID(),
    farmerId,
    ...milk,
    ...change,
  });
  expect(response.status, response.text).toBe(201);
  return response.body;
}
const decide = (c: Collection, decision: string, reason?: string) =>
  qc.post(`/admin/collections/${c.id}/decision`, { version: c.version, decision, reason });
async function accepted(farmerId: string, change: object = {}): Promise<Collection> {
  const response = await decide(await record(farmerId, change), 'ACCEPTED');
  expect(response.status, response.text).toBe(200);
  return response.body;
}
const correction = (c: Collection, change: object) => ({
  ...milk,
  quantityMl: c.quantityMl,
  temperature: c.temperature,
  fat: c.fat,
  snf: c.snf,
  version: c.version,
  ...change,
});
async function draft(farmerId: string, period = { from: yesterday, to: today }) {
  const response = await manager.post('/admin/settlements', { farmerId, ...period });
  expect(response.status, response.text).toBe(201);
  return response.body as Settlement;
}
const approve = (s: Settlement) =>
  owner.post(`/admin/settlements/${s.id}/approve`, { totalPaise: s.totalPaise });
const audits = (entityId: string) =>
  t.prisma.auditEvent.findMany({ where: { entityId }, orderBy: { id: 'asc' } });

beforeAll(async () => {
  t = await startTestApp();
  ({ browser: owner, id: ownerId } = await t.signInStaff('OWNER_ADMIN'));
  manager = (await t.signInStaff('OPERATIONS_MANAGER')).browser;
  qc = (await t.signInStaff('QC_OPERATOR')).browser;
});
afterAll(() => t.app.close());
beforeEach(async () => {
  expect((await owner.put('/admin/collection-settings', limits)).status).toBe(200);
});

describe('farmers', () => {
  it('are kept, found and changed without personal details in the audit log', async () => {
    const id = await newFarmer({ rate: false });
    const name = `Sita ${randomUUID()}`;
    const update = await manager.put(`/admin/farmers/${id}`, { ...farmerInput, name, cows: 8 });
    expect(update.status).toBe(204);
    const { body } = await manager.get(`/admin/farmers?search=${encodeURIComponent(name)}`);
    expect(body.items.map((f: { id: string }) => f.id)).toEqual([id]);
    expect((await manager.get(`/admin/farmers/${id}`)).body).toMatchObject({
      name,
      phone: '+919876501234',
      cows: 8,
      hasPaymentDetails: false,
      documents: [],
    });
    const events = await audits(id);
    expect(events.map((e) => e.action)).toEqual(['farmer.created', 'farmer.updated']);
    expect(events[1]).toMatchObject({ before: { cows: 6 }, after: { cows: 8, name: 'changed' } });
    expect(JSON.stringify(events, (_k, v) => (typeof v === 'bigint' ? String(v) : v))).not.toMatch(
      /Sita|Ravi|98765/,
    );
  });

  it('checks the input', async () => {
    const bad = await manager.post('/admin/farmers', {
      ...farmerInput,
      phone: '123',
      agreementFrom: '2026-02-01',
      agreementUntil: '2026-01-01',
    });
    expect(bad.status).toBe(422);
    expect((await manager.get('/admin/farmers/none')).status).toBe(404);
  });

  it('keep payment details encrypted, for the Owner/Admin only, with every look recorded', async () => {
    const id = await newFarmer({ rate: false });
    const path = `/admin/farmers/${id}/payment-details`;
    const details = {
      method: 'BANK',
      accountName: 'Ravi Kumar',
      accountNumber: '123456789012',
      ifsc: 'ABCD0123456',
    };
    expect((await owner.get(path)).body).toEqual({ details: null });
    expect((await owner.put(path, details)).status).toBe(204);
    const seen = await owner.get(path);
    expect(seen.body).toEqual({ details });
    expect(seen.headers['cache-control']).toContain('no-store');
    for (const browser of [manager, qc]) {
      expect((await browser.get(path)).status).toBe(403);
      expect((await browser.put(path, details)).status).toBe(403);
    }

    const row = await t.prisma.farmerPaymentDetail.findUniqueOrThrow({ where: { farmerId: id } });
    expect(row.encrypted).not.toMatch(/123456789012|ABCD0123456|Ravi/);
    const events = await audits(id);
    expect(events.map((e) => e.action)).toEqual([
      'farmer.created',
      'farmer.payment_details_changed',
      'farmer.payment_details_viewed',
    ]);
    const shown = [
      (await owner.get('/admin/farmers')).text,
      (await owner.get(`/admin/farmers/${id}`)).text,
      (await owner.get(`/admin/farmers/${id}/account`)).text,
      (await owner.get('/audit-events')).text,
    ].join();
    expect(shown).not.toMatch(/123456789012|ABCD0123456/);

    await t.prisma.farmerPaymentDetail.update({
      where: { farmerId: id },
      data: { encrypted: 'v1.AAAA' },
    });
    expect((await owner.get(path)).status).toBe(409);
    expect((await owner.put(path, { method: 'UPI', upiId: 'ravi@bank' })).status).toBe(204);
    expect((await owner.get(path)).body.details.upiId).toBe('ravi@bank');
  });

  it('cannot keep payment details without a server secret', async () => {
    const id = await newFarmer({ rate: false });
    const other = await startTestApp({ DATA_SECRET: '' });
    try {
      const { browser } = await other.signInStaff('OWNER_ADMIN');
      const response = await browser.put(`/admin/farmers/${id}/payment-details`, {
        method: 'UPI',
        upiId: 'ravi@bank',
      });
      expect(response.status).toBe(503);
    } finally {
      await other.app.close();
    }
  });

  it('keep documents private', async () => {
    const id = await newFarmer({ rate: false });
    const path = `/admin/farmers/${id}/documents`;
    const image = await sharp({
      create: { width: 60, height: 40, channels: 3, background: '#fff' },
    })
      .png()
      .toBuffer();
    const expiresOn = addDays(today, 10);
    const fields = { type: 'LICENCE', label: 'Registration', expiresOn };
    expect((await manager.upload(path, image, fields)).status).toBe(204);
    const pdf = Buffer.from('%PDF-1.7 example');
    expect(
      (await manager.upload(path, pdf, { type: 'AGREEMENT', label: 'Signed', expiresOn: '' }))
        .status,
    ).toBe(204);
    const web = Buffer.from('<script>alert(1)</script>');
    expect((await manager.upload(path, web, fields)).status).toBe(400);
    expect((await manager.upload(path, image, { ...fields, type: 'PASSWORD' })).status).toBe(422);
    expect((await qc.upload(path, image, fields)).status).toBe(403);

    const { documents } = (await manager.get(`/admin/farmers/${id}`)).body;
    expect(documents).toHaveLength(2);
    const [signed, licence] = documents;
    expect(licence).toMatchObject({ isPdf: false, expiresOn, checkedBy: null });
    const file = await manager.get(`${path}/${licence.id}`);
    expect(file.headers).toMatchObject({
      'content-type': 'image/webp',
      'cache-control': 'private, no-store',
      'x-content-type-options': 'nosniff',
    });
    const saved = await manager.get(`${path}/${signed.id}`);
    expect(saved.headers['content-type']).toBe('application/pdf');
    expect(saved.headers['content-disposition']).toMatch(/^attachment/);

    expect((await qc.get(`/admin/farmers/${id}`)).body.documents).toBeNull();
    expect((await qc.get(`${path}/${licence.id}`)).status).toBe(403);
    const other = await newFarmer({ rate: false });
    expect((await manager.get(`/admin/farmers/${other}/documents/${licence.id}`)).status).toBe(404);
    const { fileKey } = await t.prisma.farmerDocument.findUniqueOrThrow({
      where: { id: licence.id },
    });
    const open = await request(t.app.getHttpServer()).get(`/api/v1/media/${fileKey}`);
    expect(open.status).toBe(404);

    const expiring = async (browser: Browser) =>
      (await browser.get('/admin/collections/overview')).body.expiringDocuments.filter(
        (d: { farmerId: string }) => d.farmerId === id,
      );
    expect(await expiring(manager)).toHaveLength(1);
    expect(await expiring(qc)).toHaveLength(0);

    expect((await manager.put(`${path}/${licence.id}/check`, { checked: true })).status).toBe(204);
    const after = (await manager.get(`/admin/farmers/${id}`)).body.documents;
    expect(after[1].checkedBy).toBe('OPERATIONS_MANAGER');
    expect((await manager.delete(`${path}/${licence.id}`)).status).toBe(204);
    expect((await manager.get(`${path}/${licence.id}`)).status).toBe(404);
  });
});

describe('milk collections', () => {
  it('are saved once, however often the same form is sent', async () => {
    const farmerId = await newFarmer();
    const body = { requestKey: randomUUID(), farmerId, ...milk };
    const results = await Promise.all([1, 2, 3].map(() => qc.post('/admin/collections', body)));
    expect(new Set(results.map((r) => r.body.id)).size).toBe(1);
    expect(results[0]!.body).toMatchObject({ status: 'RECORDED', isLocked: false, problems: [] });
  });

  it('cannot come from the future, from an inactive farmer or for an earlier delivery', async () => {
    const farmerId = await newFarmer();
    const send = (change: object) =>
      qc.post('/admin/collections', { requestKey: randomUUID(), farmerId, ...milk, ...change });
    const tomorrow = addDays(today, 1);
    expect((await send({ date: tomorrow, forDate: tomorrow })).status).toBe(400);
    expect((await send({ forDate: addDays(yesterday, -1) })).status).toBe(400);
    expect((await send({ quantityMl: 0 })).status).toBe(422);
    await manager.put(`/admin/farmers/${farmerId}`, { ...farmerInput, active: false });
    expect((await send({})).status).toBe(409);
  });

  it('are accepted only with every reading inside the limits', async () => {
    const farmerId = await newFarmer();
    for (const change of [{ fat: null }, { temperature: 81 }, { snf: 829 }, { fat: 801 }]) {
      const row = await record(farmerId, change);
      expect(row.problems).toHaveLength(1);
      const response = await decide(row, 'ACCEPTED');
      expect(response.status).toBe(409);
      expect(response.body.error.message).toBe(row.problems[0]);
    }
    await accepted(farmerId, { temperature: 80, fat: 320, snf: 950 });
  });

  it('cannot be accepted before the limits are set', async () => {
    const row = await record(await newFarmer());
    await t.prisma.appSetting.deleteMany({ where: { key: 'collection_settings' } });
    expect((await decide(row, 'ACCEPTED')).status).toBe(409);
    expect((await decide(row, 'HELD', 'No limits yet')).status).toBe(200);
  });

  it('need a reason unless new milk is accepted, and one decision at a time', async () => {
    const row = await record(await newFarmer());
    expect((await decide(row, 'REJECTED')).status).toBe(400);
    const results = await Promise.all([
      decide(row, 'ACCEPTED'),
      decide(row, 'REJECTED', 'Smells sour'),
    ]);
    expect(results.map((r) => r.status).sort()).toEqual([200, 409]);
    const { body } = await qc.get(`/admin/collections/${row.id}`);
    const other = body.status === 'ACCEPTED' ? 'REJECTED' : 'ACCEPTED';
    expect((await decide(body, other)).status).toBe(400);
    const changed = await decide(body, other, 'Second look');
    expect(changed.body).toMatchObject({ status: other, version: 3 });
    expect(changed.body.events.map((e: { type: string }) => e.type)).toEqual([
      'RECORDED',
      body.status,
      other,
    ]);
    expect((await manager.post(`/admin/collections/${row.id}/decision`, {})).status).toBe(403);
  });

  it('keep the old values after a correction, and then need a new decision', async () => {
    const farmerId = await newFarmer();
    const row = await accepted(farmerId);
    const path = `/admin/collections/${row.id}`;
    expect((await manager.put(path, correction(row, { fat: 700 }))).status).toBe(400);
    const place = await manager.put(path, correction(row, { place: 'Dairy', reason: 'Typo' }));
    expect(place.body.status).toBe('ACCEPTED');
    const reading = correction(row, { place: 'Dairy', fat: 430, reason: 'Read it wrongly' });
    expect((await manager.put(path, reading)).status).toBe(409);
    const { body } = await manager.put(path, { ...reading, version: place.body.version });
    expect(body).toMatchObject({ status: 'RECORDED', fat: 430 });
    expect(body.events.at(-1)).toMatchObject({
      type: 'CORRECTED',
      reason: 'Read it wrongly',
      before: { fat: 420 },
      after: { fat: 430 },
    });
  });

  it('can get missing readings later without a reason', async () => {
    const row = await record(await newFarmer(), { fat: null, snf: null });
    const { status } = await qc.put(
      `/admin/collections/${row.id}`,
      correction(row, { fat: 400, snf: 850 }),
    );
    expect(status).toBe(200);
  });

  it('are totalled by farmer and date, and compared with the milk needed', async () => {
    const farmerId = await newFarmer();
    const date = '2026-03-05';
    const change = { date, forDate: date };
    await accepted(farmerId, change);
    await accepted(farmerId, { ...change, session: 'EVENING', quantityMl: 2500 });
    await decide(await record(farmerId, change), 'REJECTED', 'Too warm');
    await record(farmerId, { ...change, quantityMl: 1000 });
    const { body } = await qc.get(`/admin/collections/summary?from=${date}&to=${date}`);
    const totals = { accepted: 12_500, rejected: 10_000, held: 0, waiting: 1000 };
    expect(body.total).toEqual(totals);
    expect(body.rows).toEqual([
      { ...totals, date, farmer: { id: farmerId, name: farmerInput.name } },
    ]);

    const { createStock } = await openShop(t);
    const stock = await createStock();
    const plan = (version: number, milkMl: number | null, slotId = stock.slotId) =>
      t.prisma.supplyPlan.create({
        data: {
          slotId,
          date: new Date(date),
          version,
          bufferPercent: 5,
          confirmedById: ownerId,
          confirmedAt: new Date(),
          lines: {
            create: {
              productId: stock.productId,
              productName: 'Milk',
              unit: 'ML',
              amount: 1000,
              milkMl,
            },
          },
        },
      });
    await plan(1, 99_000);
    await plan(2, 20_000);
    await plan(1, null, (await createStock()).slotId);

    t.setTime(`${date}T06:00:00Z`);
    try {
      const { days } = (await qc.get('/admin/collections/overview')).body;
      expect(days).toEqual([
        { date, neededMl: 20_000, isIncomplete: true, acceptedMl: 12_500, waitingMl: 1000 },
        { date: '2026-03-06', neededMl: null, isIncomplete: false, acceptedMl: 0, waitingMl: 0 },
      ]);
    } finally {
      t.setTime(null);
    }
  });
});

describe('settlements', () => {
  it('pay exactly the accepted milk, once, from draft to paid', async () => {
    const farmerId = await newFarmer();
    const good = await accepted(farmerId);
    await decide(await record(farmerId), 'REJECTED', 'Too warm');
    const held = (await decide(await record(farmerId), 'HELD', 'Test again')).body;
    const s = await draft(farmerId);
    expect(s).toMatchObject({ status: 'DRAFT', totalPaise: 40_700, undecided: 1 });
    expect(s.lines).toHaveLength(1);
    expect(s.lines[0]).toMatchObject({ number: good.number, pricePaise: 4070 });
    expect(
      (await manager.post('/admin/settlements', { farmerId, from: today, to: today })).status,
    ).toBe(409);

    const adjust = (body: object) => manager.post(`/admin/settlements/${s.id}/adjustments`, body);
    expect((await adjust({ amountPaise: -700 })).status).toBe(422);
    const less = (await adjust({ amountPaise: -50_000, reason: 'Advance' })).body as Settlement;
    expect(less.totalPaise).toBe(-9300);
    expect((await approve(less)).status).toBe(409);
    await manager.delete(`/admin/settlements/${s.id}/adjustments/${less.adjustments[0]!.id}`);
    const final = (await adjust({ amountPaise: -700, reason: 'Can deposit' })).body as Settlement;
    expect(final.totalPaise).toBe(40_000);

    const pay = () =>
      owner.post(`/admin/settlements/${s.id}/pay`, { paidOn: today, reference: 'UTR 1' });
    expect((await pay()).status).toBe(409);
    expect((await approve(s)).status).toBe(409);
    const approvals = await Promise.all([approve(final), approve(final)]);
    expect(approvals.map((r) => r.status).sort()).toEqual([200, 409]);
    const account = async () => (await manager.get(`/admin/farmers/${farmerId}/account`)).body;
    expect((await account()).owedPaise).toBe(40_000);

    const payments = await Promise.all([pay(), pay()]);
    expect(payments.map((r) => r.status).sort()).toEqual([200, 409]);
    const { owedPaise, entries } = await account();
    expect(owedPaise).toBe(0);
    expect(entries.map((e: { amountPaise: number }) => e.amountPaise).sort()).toEqual(
      [-40_000, -700, 40_700].sort(),
    );

    // Milk accepted later goes into the next settlement, although it is from an earlier period.
    await decide(held, 'ACCEPTED', 'Second test is fine');
    const next = await draft(farmerId, { from: today, to: today });
    expect(next.lines.map((l) => l.collectionId)).toEqual([held.id]);
  });

  it('do not change after approval, whatever happens to rates and milk', async () => {
    const farmerId = await newFarmer();
    const row = await accepted(farmerId);
    const s = (await approve(await draft(farmerId))).body as Settlement;
    await owner.put(`/admin/farmers/${farmerId}/rates`, { ...rate, basePaise: 9000 });
    const again = (await manager.get(`/admin/settlements/${s.id}`)).body;
    expect(again).toMatchObject({ totalPaise: 40_700, lines: [{ rate, amountPaise: 40_700 }] });
    expect((await decide(row, 'REJECTED', 'Changed my mind')).status).toBe(409);
    const change = correction(row, { quantityMl: 5000, reason: 'Wrong litres' });
    expect((await manager.put(`/admin/collections/${row.id}`, change)).status).toBe(409);
    expect((await manager.delete(`/admin/settlements/${s.id}`)).status).toBe(409);
  });

  it('use the rate of each date and wait for a missing one', async () => {
    const farmerId = await newFarmer({ rate: false });
    await accepted(farmerId, { date: addDays(today, -2) });
    await accepted(farmerId);
    const s = await draft(farmerId);
    expect(s).toMatchObject({ totalPaise: null, lines: [{ rate: null }, { rate: null }] });
    expect((await owner.post(`/admin/settlements/${s.id}/approve`, { totalPaise: 0 })).status).toBe(
      409,
    );
    const path = `/admin/farmers/${farmerId}/rates`;
    await owner.put(path, rate);
    await owner.put(path, { ...rate, startsOn: yesterday, basePaise: 5000 });
    const priced = (await manager.get(`/admin/settlements/${s.id}`)).body as Settlement;
    expect(priced.lines.map((l) => l.pricePaise)).toEqual([4070, 5070]);
    expect((await owner.delete(`${path}/${yesterday}`)).body.rates).toHaveLength(1);
    expect((await approve(priced)).status).toBe(409);
    expect((await manager.put(path, rate)).status).toBe(403);
    expect((await manager.post(`/admin/settlements/${s.id}/approve`, {})).status).toBe(403);
    expect((await qc.get(`/admin/settlements/${s.id}`)).status).toBe(403);
    expect((await manager.delete(`/admin/settlements/${s.id}`)).status).toBe(204);
  });

  it('are protected by the database itself', async () => {
    const farmerId = await newFarmer();
    const row = await accepted(farmerId);
    const s = (await approve(await draft(farmerId))).body as Settlement;
    const { prisma } = t;
    await expect(
      prisma.milkCollection.update({ where: { id: row.id }, data: { quantityMl: 1 } }),
    ).rejects.toThrow(/settled milk/);
    await expect(
      prisma.settlementLine.deleteMany({ where: { settlementId: s.id } }),
    ).rejects.toThrow(/append-only/);
    await expect(
      prisma.farmerLedgerEntry.updateMany({ where: { farmerId }, data: { amountPaise: 1 } }),
    ).rejects.toThrow(/append-only/);
    await expect(prisma.milkCollectionEvent.deleteMany({})).rejects.toThrow(/append-only/);

    const rejected = (await decide(await record(farmerId), 'REJECTED', 'Too warm')).body;
    const line = await prisma.settlementLine.findUniqueOrThrow({ where: { collectionId: row.id } });
    await expect(
      prisma.settlementLine.create({ data: { ...line, collectionId: rejected.id } }),
    ).rejects.toThrow(/only accepted milk/);
    await expect(prisma.settlementLine.create({ data: line })).rejects.toThrow();
  });
});
