import { staffRoles, type StaffRole } from '@freshfactory/contracts';
import request from 'supertest';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { Browser, startTestApp, type TestApp } from './support.js';

let t: TestApp;
let routes: { method: string; path: string }[];

const publicRoutes = new Set([
  'GET /config',
  'GET /health/live',
  'GET /health/ready',
  'POST /staff-invitations/preview',
  'POST /staff-invitations/accept',
  'GET /catalogue/products',
  'GET /catalogue/products/some-slug',
  'GET /serviceability',
  'GET /delivery-options',
  'GET /media/some-key',
  'POST /cart/quote',
  'POST /webhooks/razorpay',
]);

beforeAll(async () => {
  t = await startTestApp();
  const { body } = await request(t.app.getHttpServer()).get('/api/docs-json');
  routes = Object.entries(body.paths as Record<string, object>).flatMap(([path, methods]) =>
    Object.keys(methods).map((method) => ({
      method: method.toUpperCase(),
      path: path.replace('/api/v1', '').replace(/\{(\w+)\}/g, 'some-$1'),
    })),
  );
});
afterAll(() => t.app.close());

const protectedRoutes = () => routes.filter((r) => !publicRoutes.has(`${r.method} ${r.path}`));
const isCustomerRoute = (path: string) => /^\/(me|orders|tickets|subscriptions|balance)/.test(path);

async function statuses(browser: Browser, list: typeof routes) {
  const result: Record<string, number> = {};
  for (const { method, path } of list) {
    result[`${method} ${path}`] = (await browser.send(method, path, {})).status;
  }
  return result;
}

it('every route except the known public ones needs a login', async () => {
  expect(routes.length).toBeGreaterThan(15);
  const customerRoutes = protectedRoutes().filter((r) => isCustomerRoute(r.path));
  const staffRoutes = protectedRoutes().filter((r) => !isCustomerRoute(r.path));
  const results = {
    ...(await statuses(t.customerBrowser(), customerRoutes)),
    ...(await statuses(t.staffBrowser(), staffRoutes)),
  };
  expect(Object.keys(results)).toHaveLength(protectedRoutes().length);
  for (const status of Object.values(results)) expect(status).toBe(401);
});

it('a customer session opens no staff route', async () => {
  const { browser } = await t.signInCustomer();
  const staffBrowser = t.staffBrowser();
  staffBrowser.copyCookiesFrom(browser);
  const list = protectedRoutes().filter((r) => !isCustomerRoute(r.path));
  for (const status of Object.values(await statuses(staffBrowser, list))) expect(status).toBe(401);
});

it('a staff session opens no customer route', async () => {
  const { browser } = await t.signInStaff('OWNER_ADMIN');
  const customerBrowser = t.customerBrowser();
  customerBrowser.copyCookiesFrom(browser);
  const list = protectedRoutes().filter((r) => isCustomerRoute(r.path));
  for (const status of Object.values(await statuses(customerBrowser, list))) {
    expect(status).toBe(401);
  }
});

/** Everything beyond their own account that each role may open. Anything unlisted must be refused. */
const viewOnly = [
  'GET /admin/categories',
  'GET /admin/products',
  'GET /admin/products/some-id',
  'GET /admin/zones',
  'GET /admin/zones/some-id',
  'GET /admin/delivery-settings',
  'GET /admin/orders',
  'GET /admin/orders/some-id',
  'GET /admin/preparation',
  'GET /admin/dashboard',
  'GET /admin/customers',
  'GET /admin/customers/some-id',
  'GET /admin/tickets',
  'GET /admin/tickets/some-id',
  'GET /admin/tickets/some-id/photos/some-photoId',
  'GET /admin/ticket-owners',
  'GET /admin/refund-requests',
  'GET /admin/subscriptions',
  'GET /admin/subscriptions/some-id',
  'GET /admin/customers/some-id/balance',
  'GET /admin/balance-returns',
];
const support = [
  'PATCH /admin/tickets/some-id',
  'POST /admin/tickets/some-id/messages',
  'POST /admin/tickets/some-id/solve',
  'POST /admin/orders/some-id/refund-requests',
  'POST /admin/subscriptions/some-id/pause',
  'POST /admin/subscriptions/some-id/cancel',
  'PUT /admin/subscriptions/some-id/deliveries/some-date',
  'POST /admin/customers/some-id/balance/returns',
];
const viewFarmers = [
  'GET /admin/farmers',
  'GET /admin/farmers/some-id',
  'GET /admin/collections',
  'GET /admin/collections/summary',
  'GET /admin/collections/overview',
  'GET /admin/collections/some-id',
  'GET /admin/collection-settings',
];
const viewBatches = [
  'GET /admin/quality-settings',
  'GET /admin/batches',
  'GET /admin/batches/overview',
  'GET /admin/batches/usable-milk',
  'GET /admin/batches/some-id',
  'GET /admin/collections/some-id/quality',
  'GET /admin/quality-results/some-id/report',
  'GET /admin/orders/some-id/packs',
  'GET /admin/trace',
  'GET /admin/recalls',
  'GET /admin/recalls/some-id',
];
const viewStock = [
  'GET /admin/stock/packs',
  'GET /admin/stock/bulk',
  'GET /admin/stock/overview',
  'GET /admin/stock/plan',
  'GET /admin/stock/changes',
  'GET /admin/materials',
  'GET /admin/recipes',
];
const recordStock = [
  'POST /admin/stock/changes',
  'PUT /admin/stock/packs/some-id/place',
  'POST /admin/materials/some-id/lots',
];
const manageStock = [
  'POST /admin/stock/fill-orders',
  'PUT /admin/stock/settings',
  'POST /admin/storage-places',
  'PUT /admin/storage-places/some-id',
  'POST /admin/materials',
  'PUT /admin/materials/some-id',
  'PUT /admin/recipes/some-productId',
];
const recordBatches = [
  'POST /admin/batches',
  'PUT /admin/batches/some-id',
  'PUT /admin/batches/some-id/inputs',
  'POST /admin/batches/some-id/packs',
  'PUT /admin/pack-batches/some-id',
  'POST /admin/pack-batches/some-id/hold',
  'POST /admin/batches/some-id/results',
  'POST /admin/collections/some-id/results',
  'POST /admin/recalls',
  'POST /admin/recalls/some-id/notes',
  'PUT /admin/recalls/some-id/packs/some-packBatchId',
];
const recordMilk = ['POST /admin/collections', 'PUT /admin/collections/some-id'];
const allowed: Record<Exclude<StaffRole, 'OWNER_ADMIN'>, string[]> = {
  OPERATIONS_MANAGER: [
    ...viewOnly,
    ...support,
    'POST /admin/orders/status',
    'POST /admin/orders/some-id/replacement',
    'GET /admin/demand',
    'POST /admin/supply-plans',
    'PUT /admin/products/some-id/milk',
    'PUT /admin/products/some-id/daily-limit',
    'PUT /admin/products/some-id/daily-limits/some-date',
    'PUT /admin/slots/some-id/exceptions/some-date',
    'DELETE /admin/slots/some-id/exceptions/some-date',
    ...viewFarmers,
    ...recordMilk,
    ...viewBatches,
    ...recordBatches,
    ...viewStock,
    ...recordStock,
    ...manageStock,
    'GET /admin/batch-links',
    'POST /admin/batch-links',
    'POST /admin/batch-links/remove',
    'POST /admin/farmers',
    'PUT /admin/farmers/some-id',
    'POST /admin/farmers/some-id/documents',
    'GET /admin/farmers/some-id/documents/some-documentId',
    'PUT /admin/farmers/some-id/documents/some-documentId/check',
    'DELETE /admin/farmers/some-id/documents/some-documentId',
    'GET /admin/farmers/some-id/account',
    'GET /admin/settlements',
    'GET /admin/settlements/some-id',
    'POST /admin/settlements',
    'DELETE /admin/settlements/some-id',
    'POST /admin/settlements/some-id/adjustments',
    'DELETE /admin/settlements/some-id/adjustments/some-adjustmentId',
  ],
  SUPPORT: [...viewOnly, ...support],
  QC_OPERATOR: [
    ...viewFarmers,
    ...recordMilk,
    ...viewBatches,
    ...recordBatches,
    ...viewStock,
    ...recordStock,
    'POST /admin/collections/some-id/decision',
    'POST /admin/pack-batches/some-id/decision',
  ],
  DELIVERY_PARTNER: [],
};

it.each(staffRoles.filter((role) => role !== 'OWNER_ADMIN'))(
  '%s can open only what the role allows',
  async (role) => {
    const { browser } = await t.signInStaff(role);
    const list = protectedRoutes().filter((r) => !isCustomerRoute(r.path));
    const results = await statuses(browser, list);
    const open = Object.keys(results).filter((route) => results[route] !== 403);
    expect(open.sort()).toEqual(['GET /staff/me', ...allowed[role]].sort());
  },
);
