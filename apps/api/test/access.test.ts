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
]);

beforeAll(async () => {
  t = await startTestApp();
  const { body } = await request(t.app.getHttpServer()).get('/api/docs-json');
  routes = Object.entries(body.paths as Record<string, object>).flatMap(([path, methods]) =>
    Object.keys(methods).map((method) => ({
      method: method.toUpperCase(),
      path: path.replace('/api/v1', '').replace('{id}', 'some-id'),
    })),
  );
});
afterAll(() => t.app.close());

const protectedRoutes = () => routes.filter((r) => !publicRoutes.has(`${r.method} ${r.path}`));
const isCustomerRoute = (path: string) => path.startsWith('/me');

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

it.each(
  staffRoles.filter((role): role is Exclude<StaffRole, 'OWNER_ADMIN'> => role !== 'OWNER_ADMIN'),
)('%s can open only their own account', async (role) => {
  const { browser } = await t.signInStaff(role);
  const list = protectedRoutes().filter((r) => !isCustomerRoute(r.path));
  const { 'GET /staff/me': own, ...others } = await statuses(browser, list);
  expect(own).toBe(200);
  for (const status of Object.values(others)) expect(status).toBe(403);
});
