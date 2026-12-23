import type { AddressInput } from '@freshfactory/contracts';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startTestApp, type TestApp } from './support.js';

let t: TestApp;
beforeAll(async () => {
  t = await startTestApp();
});
afterAll(() => t.app.close());

const address = (changes: Partial<AddressInput> = {}) => ({
  recipientName: 'Asha Rao',
  phone: '98765 43210',
  line1: 'Flat 4B',
  city: 'Bengaluru',
  pincode: '560100',
  ...changes,
});

describe('profile', () => {
  it('saves a name and phone in one format', async () => {
    const { browser } = await t.signInCustomer();
    const response = await browser.patch('/me', { name: ' Asha ', phone: '098765-43210' });
    expect(response.body).toMatchObject({ name: 'Asha', phone: '+919876543210' });
  });

  it('ignores fields a customer may not change', async () => {
    const { browser, email } = await t.signInCustomer();
    await browser.patch('/me', { name: 'A', phone: '9876543210', email: 'x@y.com', id: 'x' });
    expect((await browser.get('/me')).body.email).toBe(email);
  });

  it('names each invalid field', async () => {
    const { browser } = await t.signInCustomer();
    const response = await browser.patch('/me', { name: '', phone: '12345' });
    expect(response.status).toBe(422);
    const paths = response.body.error.details.map((d: { path: string }) => d.path);
    expect(paths).toEqual(['name', 'phone']);
  });

  it('records which terms were accepted, once', async () => {
    const { browser } = await t.signInCustomer();
    const { termsVersion } = (await browser.get('/config')).body;
    expect((await browser.post('/me/consents', { termsVersion: 'old' })).status).toBe(409);
    await browser.post('/me/consents', { termsVersion });
    const response = await browser.post('/me/consents', { termsVersion });
    expect(response.body.termsAccepted).toBe(true);
    const count = await t.prisma.customerConsent.count({ where: { customerId: response.body.id } });
    expect(count).toBe(1);
  });

  it('refuses a change sent from another website', async () => {
    const { browser } = await t.signInCustomer();
    browser.origin = 'https://evil.example';
    expect((await browser.patch('/me', { name: 'A', phone: '9876543210' })).status).toBe(403);
  });
});

describe('addresses', () => {
  it('always keeps exactly one default', async () => {
    const { browser } = await t.signInCustomer();
    const first = (await browser.post('/me/addresses', address())).body;
    expect(first.isDefault).toBe(true);
    const second = (await browser.post('/me/addresses', address({ isDefault: true }))).body;

    const defaults = async () =>
      (await browser.get('/me/addresses')).body.items
        .filter((a: { isDefault: boolean }) => a.isDefault)
        .map((a: { id: string }) => a.id);
    expect(await defaults()).toEqual([second.id]);

    await browser.patch(`/me/addresses/${second.id}`, address({ isDefault: false }));
    expect(await defaults()).toEqual([second.id]);

    expect((await browser.delete(`/me/addresses/${second.id}`)).status).toBe(204);
    expect(await defaults()).toEqual([first.id]);
  });

  it('handles several default changes at the same moment', async () => {
    const { browser } = await t.signInCustomer();
    const responses = await Promise.all(
      Array.from({ length: 6 }, () => browser.post('/me/addresses', address({ isDefault: true }))),
    );
    expect(responses.map((r) => r.status)).toEqual(Array(6).fill(201));
    const { items } = (await browser.get('/me/addresses')).body;
    expect(items).toHaveLength(6);
    expect(items.filter((a: { isDefault: boolean }) => a.isDefault)).toHaveLength(1);
  });

  it('hides one customer’s addresses from another', async () => {
    const owner = (await t.signInCustomer()).browser;
    const other = (await t.signInCustomer()).browser;
    const { id } = (await owner.post('/me/addresses', address())).body;

    expect((await other.get('/me/addresses')).body.items).toEqual([]);
    expect((await other.patch(`/me/addresses/${id}`, address({ city: 'X' }))).status).toBe(404);
    expect((await other.delete(`/me/addresses/${id}`)).status).toBe(404);
    expect((await owner.get('/me/addresses')).body.items[0].city).toBe('Bengaluru');
  });

  it('rejects a bad pincode', async () => {
    const { browser } = await t.signInCustomer();
    const response = await browser.post('/me/addresses', address({ pincode: '01234' }));
    expect(response.status).toBe(422);
  });
});
