import { randomInt, randomUUID } from 'node:crypto';
import type { Page } from '@playwright/test';
import { adminUrl } from './environment.js';
import { expect, readEmail, uniqueEmail } from './support.js';

/** Creates a product and an area through the API, because catalogue.spec.ts covers those screens. */
export async function openShop(page: Page) {
  const id = randomUUID().slice(0, 8);
  const send = async (method: 'post' | 'put', path: string, data: object) => {
    const response = await page.request[method](`${adminUrl}/api/v1/admin${path}`, { data });
    expect(response.ok(), `${path}: ${await response.text()}`).toBe(true);
    return response.json();
  };
  const name = `Order milk ${id}`;
  const pincode = String(randomInt(800_000, 899_999));
  const category = await send('post', '/categories', { name: `Orders ${id}` });
  const product = await send('post', '/products', { categoryId: category.id, name, unit: 'ML' });
  const withPack = await send('post', `/products/${product.id}/variants`, {
    size: 500,
    sku: `O-${id}`,
  });
  await send('post', `/variants/${withPack.variants[0].id}/prices`, { pricePaise: 3550 });
  await send('put', `/products/${product.id}/status`, { status: 'PUBLISHED' });
  const zone = await send('post', '/zones', {
    name: `Orders ${id}`,
    active: true,
    pincodes: [pincode],
  });
  const withSlot = await send('post', `/zones/${zone.id}/slots`, {
    name: 'Morning',
    startMinute: 360,
    endMinute: 480,
    weekdays: [0, 1, 2, 3, 4, 5, 6],
    capacity: 50,
    cutoffDaysBefore: 1,
    cutoffMinute: 1260,
    active: true,
  });
  return {
    name,
    pincode,
    packId: withPack.variants[0].id as string,
    slotId: withSlot.slots[0].id as string,
  };
}

/** Fills in the sign-in page with an email code, then the first-time details. */
export async function signUp(page: Page): Promise<string> {
  const email = uniqueEmail('asha');
  await page.getByLabel('Email').fill(email);
  await page.getByRole('button', { name: 'Email me a code' }).click();
  await page.getByLabel('Code').fill(/\b\d{6}\b/.exec(await readEmail(email))![0]);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await page.getByLabel('Name').fill('Asha Rao');
  await page.getByLabel('Mobile number').fill('98765 43210');
  await page.getByRole('checkbox').check();
  await page.getByRole('button', { name: 'Continue' }).click();
  return email;
}
