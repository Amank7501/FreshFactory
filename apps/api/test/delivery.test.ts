import type { DeliveryOptions } from '@freshfactory/contracts';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { startTestApp, type Browser, type TestApp } from './support.js';

let t: TestApp;
let owner: Browser;
let manager: Browser;
beforeAll(async () => {
  t = await startTestApp();
  owner = (await t.signInStaff('OWNER_ADMIN')).browser;
  manager = (await t.signInStaff('OPERATIONS_MANAGER')).browser;
});
afterEach(() => t.setTime(null));
afterAll(() => t.app.close());

const slot = {
  name: 'Morning',
  startMinute: 360,
  endMinute: 480,
  weekdays: [0, 1, 2, 3, 4, 5, 6],
  capacity: 50,
  cutoffDaysBefore: 1,
  cutoffMinute: 1260,
  active: true,
};
let next = 560000;
async function area() {
  const pincode = String(++next);
  const created = await owner.post('/admin/zones', {
    name: `Area ${pincode}`,
    active: true,
    pincodes: [pincode],
  });
  const { body } = await owner.post(`/admin/zones/${created.body.id}/slots`, slot);
  return {
    id: body.id as string,
    slotId: body.slots[0].id as string,
    pincode,
    name: body.name as string,
  };
}
const optionsFor = async (pincode: string) =>
  (await t.customerBrowser().get(`/delivery-options?pincode=${pincode}`)).body as DeliveryOptions;
const reasons = async (pincode: string) =>
  Object.fromEntries((await optionsFor(pincode)).dates.map((d) => [d.date, d.slots[0]?.reason]));

describe('customers', () => {
  it('see whether a pincode is served', async () => {
    const zone = await area();
    const browser = t.customerBrowser();
    const served = async (pincode: string) =>
      (await browser.get(`/serviceability?pincode=${pincode}`)).body.served;
    expect(await served(zone.pincode)).toBe(true);
    expect(await served('999999')).toBe(false);
    expect((await browser.get('/serviceability?pincode=12')).status).toBe(422);
    await owner.patch(`/admin/zones/${zone.id}`, {
      name: zone.name,
      active: false,
      pincodes: [zone.pincode],
    });
    expect(await served(zone.pincode)).toBe(false);
    expect(await optionsFor(zone.pincode)).toMatchObject({ served: false, dates: [] });
  });

  it('see the next 7 days, and tomorrow closes at 9 PM India time', async () => {
    const { pincode } = await area();
    t.setTime('2030-01-01T15:29:59.999Z');
    const before = await reasons(pincode);
    expect(Object.keys(before)).toHaveLength(7);
    expect(before['2030-01-02']).toBeNull();
    t.setTime('2030-01-01T15:30:00.000Z');
    const after = await reasons(pincode);
    expect(after['2030-01-02']).toBe('CUTOFF_PASSED');
    expect(after['2030-01-03']).toBeNull();
    t.setTime('2030-01-01T18:30:00.000Z');
    expect(Object.keys(await reasons(pincode))[0]).toBe('2030-01-03');
  });

  it('never see capacity or slots that are switched off', async () => {
    const zone = await area();
    await owner.post(`/admin/zones/${zone.id}/slots`, {
      ...slot,
      name: 'Evening',
      active: false,
      capacity: 98765,
    });
    const options = await optionsFor(zone.pincode);
    expect(options.dates[0]?.slots).toHaveLength(1);
    expect(JSON.stringify(options)).not.toMatch(/capacity|98765/);
  });
});

describe('date changes', () => {
  it('let the manager close, limit and restore one date', async () => {
    t.setTime('2030-01-01T06:00:00Z');
    const { pincode, slotId } = await area();
    const path = `/admin/slots/${slotId}/exceptions/2030-01-03`;
    expect((await manager.put(path, { closed: true, capacity: null })).status).toBe(200);
    expect(await reasons(pincode)).toMatchObject({
      '2030-01-02': null,
      '2030-01-03': 'CLOSED',
      '2030-01-04': null,
    });
    await manager.put(path, { closed: false, capacity: 0 });
    expect((await reasons(pincode))['2030-01-03']).toBe('FULL');
    await manager.delete(path);
    expect((await reasons(pincode))['2030-01-03']).toBeNull();
    expect((await manager.put(path, { closed: true, capacity: 5 })).status).toBe(422);
    expect(
      (
        await manager.put(`/admin/slots/${slotId}/exceptions/2029-12-31`, {
          closed: true,
          capacity: null,
        })
      ).status,
    ).toBe(400);
    const { items } = (await owner.get('/audit-events')).body;
    expect(items[0]).toMatchObject({
      action: 'slot.date_changed',
      actorName: 'OPERATIONS_MANAGER',
    });
  });
});

describe('areas', () => {
  it('never share a pincode, even when added at the same moment', async () => {
    const pincode = String(++next);
    const zone = (name: string) =>
      owner.post('/admin/zones', { name, active: true, pincodes: [pincode] });
    const results = await Promise.all([zone('Race A'), zone('Race B'), zone('Race C')]);
    expect(results.map((r) => r.status).sort()).toEqual([201, 409, 409]);
    const late = await zone('Race D');
    expect(late.body.error.message).toMatch(new RegExp(`^${pincode} already belongs to Race`));
    expect(await t.prisma.deliveryZone.count({ where: { name: { startsWith: 'Race' } } })).toBe(1);
  });

  it('can swap pincodes and refuse a duplicate name', async () => {
    const [a, b] = [await area(), await area()];
    const save = (z: typeof a, pincodes: string[], name = z.name) =>
      owner.patch(`/admin/zones/${z.id}`, { name, active: true, pincodes });
    const extra = String(++next);
    expect((await save(a, [extra])).body.pincodes).toEqual([extra]);
    expect((await save(b, [b.pincode, a.pincode])).body.pincodes).toHaveLength(2);
    expect((await save(b, [b.pincode], a.name)).status).toBe(409);
  });

  it('refuse slots that make no sense', async () => {
    const { id } = await area();
    const bad = [
      { endMinute: 300 },
      { weekdays: [] },
      { cutoffDaysBefore: 0 },
      { capacity: -1 },
      { startMinute: null },
    ];
    for (const change of bad) {
      const response = await owner.post(`/admin/zones/${id}/slots`, {
        ...slot,
        name: 'Bad',
        ...change,
      });
      expect(response.status, JSON.stringify(change)).toBe(422);
    }
    expect((await owner.post(`/admin/zones/${id}/slots`, slot)).status).toBe(409);
  });
});

it('the number of days shown can be changed', async () => {
  const { pincode } = await area();
  await owner.put('/admin/delivery-settings', { bookingWindowDays: 3 });
  expect((await optionsFor(pincode)).dates).toHaveLength(3);
  expect((await owner.put('/admin/delivery-settings', { bookingWindowDays: 0 })).status).toBe(422);
  await owner.put('/admin/delivery-settings', { bookingWindowDays: 7 });
});
