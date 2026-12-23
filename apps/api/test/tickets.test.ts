import { addDays } from '@freshfactory/contracts';
import request from 'supertest';
import sharp from 'sharp';
import { afterAll, afterEach, beforeAll, expect, it } from 'vitest';
import { openShop, type Shop } from './shop.js';
import { startTestApp, type Browser, type TestApp } from './support.js';

let t: TestApp;
let shop: Shop;
let support: { browser: Browser; id: string };
let photo: Buffer;

beforeAll(async () => {
  t = await startTestApp();
  shop = await openShop(t);
  support = await t.signInStaff('SUPPORT');
  photo = await sharp({ create: { width: 40, height: 30, channels: 3, background: 'red' } })
    .withExif({ IFD0: { Copyright: 'secret-location' } })
    .jpeg()
    .toBuffer();
});
afterEach(() => t.setTime(null));
afterAll(() => t.app.close());

const paidOrder = async () => {
  const placed = await shop.placeOrder(await shop.createStock());
  await shop.pay(placed.browser, placed.order.id);
  return placed;
};
const report = (browser: Browser, orderId: string, type = 'DAMAGED') =>
  browser.post('/tickets', { orderId, type, text: 'One packet is torn' });
const upload = (browser: Browser, id: string, file = photo) =>
  request(t.app.getHttpServer())
    .post(`/api/v1/tickets/${id}/photos`)
    .set('origin', browser.origin)
    .set('cookie', browser.cookieHeader())
    .attach('file', file, 'photo.jpg');

it('goes from a report to a result the customer can see', async () => {
  const { browser, order, email } = await paidOrder();
  const created = await report(browser, order.id);
  expect(created.status).toBe(201);
  const { id, number } = created.body;
  expect((await report(browser, order.id)).status).toBe(409);
  expect((await browser.get(`/orders/${order.id}`)).body.tickets).toMatchObject([{ number }]);

  const path = `/admin/tickets/${id}`;
  await support.browser.post(`${path}/messages`, { text: 'Check the van first', isNote: true });
  await support.browser.post(`${path}/messages`, { text: 'Sorry, we are checking', isNote: false });
  const seen = (await support.browser.get(path)).body;
  expect(seen).toMatchObject({ status: 'IN_PROGRESS', ownerId: support.id, urgent: false });
  expect(seen.messages.map((m: { from: string }) => m.from)).toEqual(['CUSTOMER', 'NOTE', 'STAFF']);

  const mine = await browser.get(`/tickets/${id}`);
  expect(mine.body.messages.map((m: { from: string }) => m.from)).toEqual(['CUSTOMER', 'SUPPORT']);
  expect(mine.text).not.toContain('van first');
  expect(mine.text).not.toContain('SUPPORT@');

  const solved = await support.browser.post(`${path}/solve`, {
    version: seen.version,
    result: 'We will return ₹35',
  });
  expect(solved.body.status).toBe('SOLVED');
  await shop.runJobs();
  expect(t.lastEmail(email)).toMatchObject({ subject: `Your ticket ${number} is solved` });
  expect(t.lastEmail(email).text).toContain(`/support/${id}`);
  expect((await browser.get(`/tickets/${id}`)).body).toMatchObject({
    result: 'We will return ₹35',
    canReply: true,
  });
  const audit = (await shop.owner.get('/audit-events')).body.items[0];
  expect(audit).toMatchObject({ action: 'ticket.solved', entityLabel: number });
});

it('can be reopened by a reply for a limited time', async () => {
  const { browser, order } = await paidOrder();
  const { id } = (await report(browser, order.id)).body;
  await support.browser.post(`/admin/tickets/${id}/solve`, { version: 1, result: 'All done' });
  const reopened = await browser.post(`/tickets/${id}/messages`, { text: 'It happened again' });
  expect(reopened.body).toMatchObject({ status: 'OPEN', result: null });
  await support.browser.post(`/admin/tickets/${id}/solve`, { version: 3, result: 'All done' });
  shop.minutesLater(8 * 24 * 60);
  expect((await browser.get(`/tickets/${id}`)).body.canReply).toBe(false);
  expect((await browser.post(`/tickets/${id}/messages`, { text: 'Too late' })).status).toBe(409);
});

it('is accepted only for a paid order and only for a limited time', async () => {
  const unpaid = await shop.placeOrder(await shop.createStock());
  expect((await report(unpaid.browser, unpaid.order.id)).status).toBe(409);
  const { browser, order } = await paidOrder();
  t.setTime(`${addDays(order.date, 8)}T06:00:00Z`);
  expect((await report(browser, order.id)).status).toBe(409);
  t.setTime(`${addDays(order.date, 7)}T06:00:00Z`);
  expect((await report(browser, order.id)).status).toBe(201);
});

it('shows quality problems first', async () => {
  const first = await paidOrder();
  const second = await paidOrder();
  await report(first.browser, first.order.id, 'OTHER');
  const { id } = (await report(second.browser, second.order.id, 'QUALITY')).body;
  const { items } = (await support.browser.get('/admin/tickets')).body;
  expect(items[0]).toMatchObject({ id, urgent: true });
  const mine = (await support.browser.get('/admin/tickets?mine=true')).body.items;
  expect(mine.map((i: { id: string }) => i.id)).not.toContain(id);
});

it('stops two staff members from overwriting each other', async () => {
  const { browser, order } = await paidOrder();
  const { id } = (await report(browser, order.id)).body;
  const results = await Promise.all([
    support.browser.patch(`/admin/tickets/${id}`, { version: 1, ownerId: support.id }),
    shop.owner.patch(`/admin/tickets/${id}`, { version: 1, status: 'IN_PROGRESS' }),
  ]);
  expect(results.map((r) => r.status).sort()).toEqual([200, 409]);
  const driver = await t.createStaff('DELIVERY_PARTNER');
  const { version } = (await support.browser.get(`/admin/tickets/${id}`)).body;
  const wrong = await support.browser.patch(`/admin/tickets/${id}`, {
    version,
    ownerId: driver.id,
  });
  expect(wrong.status).toBe(409);
});

it('keeps tickets and photos private', async () => {
  const { browser, order } = await paidOrder();
  const { id } = (await report(browser, order.id)).body;
  const added = await upload(browser, id);
  expect(added.status).toBe(201);
  const photoPath = `/tickets/${id}/photos/${added.body.photos[0].id}`;
  const shown = await browser.get(photoPath);
  expect(shown.headers).toMatchObject({
    'content-type': 'image/webp',
    'cache-control': 'private, no-store',
  });
  expect(shown.body.toString('latin1')).not.toContain('secret-location');
  expect((await support.browser.get(`/admin${photoPath}`)).status).toBe(200);

  const other = (await t.signInCustomer()).browser;
  for (const path of [`/tickets/${id}`, photoPath]) {
    expect((await other.get(path)).status, path).toBe(404);
    expect((await t.customerBrowser().get(path)).status, path).toBe(401);
  }
  expect((await other.post(`/tickets/${id}/messages`, { text: 'Hello there' })).status).toBe(404);
  expect((await upload(other, id)).status).toBe(404);
  expect((await report(other, order.id)).status).toBe(404);
  expect((await other.get('/tickets')).body.items).toEqual([]);
  // The public photo address refuses ticket files, even with the right name.
  const { fileKey } = await t.prisma.ticketPhoto.findFirstOrThrow({ where: { ticketId: id } });
  expect((await other.get(`/media/${fileKey}`)).status).toBe(404);
});

it('limits photos, and deletes them some time after the ticket is solved', async () => {
  const { browser, order } = await paidOrder();
  const { id } = (await report(browser, order.id)).body;
  expect((await upload(browser, id, Buffer.from('not an image'))).status).toBe(400);
  expect((await upload(browser, id, Buffer.alloc(6 * 1024 * 1024))).status).toBe(413);
  const results = await Promise.all([1, 2, 3, 4].map(() => upload(browser, id)));
  expect(results.map((r) => r.status).sort()).toEqual([201, 201, 201, 409]);
  await support.browser.post(`/admin/tickets/${id}/solve`, { version: 1, result: 'All done' });
  shop.minutesLater(179 * 24 * 60);
  await shop.runJobs();
  expect(await t.prisma.ticketPhoto.count({ where: { ticketId: id } })).toBe(3);
  shop.minutesLater(181 * 24 * 60);
  await shop.runJobs();
  expect(await t.prisma.ticketPhoto.count({ where: { ticketId: id } })).toBe(0);
});

it('shows the customer a refund on the ticket, without the reason', async () => {
  const { browser, order } = await paidOrder();
  const { id } = (await report(browser, order.id)).body;
  expect((await browser.get(`/tickets/${id}`)).body.refunds).toEqual([]);

  const asked = await support.browser.post(`/admin/orders/${order.id}/refund-requests`, {
    amountPaise: 1500,
    reason: 'Internal reason',
    ticketId: id,
  });
  await shop.owner.post(`/admin/refund-requests/${asked.body.id}/approve`);
  await shop.runJobs();

  const seen = await browser.get(`/tickets/${id}`);
  expect(seen.body.refunds).toEqual([
    { id: expect.any(String), amountPaise: 1500, status: 'COMPLETED', toBalance: false },
  ]);
  expect(seen.text).not.toContain('Internal reason');
});
