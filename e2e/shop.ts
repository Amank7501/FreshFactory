import { randomInt, randomUUID } from 'node:crypto';
import { businessDate } from '@freshfactory/contracts';
import type { Page } from '@playwright/test';
import pg from 'pg';
import { adminUrl, databaseUrl } from './environment.js';
import { expect, readEmail, uniqueEmail } from './support.js';

/** Sends requests as the staff member who is signed in on this page. */
export const staffApi =
  (page: Page) => async (method: 'post' | 'put', path: string, data: object) => {
    const response = await page.request[method](`${adminUrl}/api/v1/admin${path}`, { data });
    const text = await response.text();
    expect(response.ok(), `${path}: ${text}`).toBe(true);
    return text ? JSON.parse(text) : null;
  };

/** Creates a product and an area through the API, because catalogue.spec.ts covers those screens. */
export async function openShop(page: Page) {
  const id = randomUUID().slice(0, 8);
  const send = staffApi(page);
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
    productId: product.id as string,
    packId: withPack.variants[0].id as string,
    slotId: withSlot.slots[0].id as string,
  };
}

/** Accepted milk of today, through the API, because farmers.spec.ts covers those screens. */
export async function acceptMilk(page: Page, quantityMl: number) {
  const send = staffApi(page);
  const today = businessDate(new Date());
  await send('put', '/collection-settings', {
    maxTemperature: 80,
    minFat: 320,
    maxFat: 800,
    minSnf: 830,
    maxSnf: 950,
    periodDays: 10,
    documentWarningDays: 30,
  });
  const farmer = await send('post', '/farmers', {
    name: `Sita ${randomUUID().slice(0, 8)}`,
    phone: '9876501234',
    location: 'Village',
    cows: 1,
    buffaloes: 0,
    dailySupplyMl: null,
    agreementFrom: null,
    agreementUntil: null,
    active: true,
  });
  const recorded = await send('post', '/collections', {
    requestKey: randomUUID(),
    farmerId: farmer.id,
    session: 'MORNING',
    date: today,
    minute: 0,
    quantityMl,
    place: 'Village',
    temperature: 60,
    fat: 420,
    snf: 840,
    forDate: today,
  });
  const milk = await send('post', `/collections/${recorded.id}/decision`, {
    version: recorded.version,
    decision: 'ACCEPTED',
  });
  return milk as { id: string; number: string };
}

/** Released packs of half a litre, through the API, because batches.spec.ts covers those screens. */
export async function releasePacks(
  page: Page,
  { productId, packId }: { productId: string; packId: string },
  packs: number,
) {
  const send = staffApi(page);
  const today = businessDate(new Date());
  const quantityMl = packs * 500 + 1000;
  const milk = await acceptMilk(page, quantityMl);
  await send('put', `/process-rules/${productId}`, {
    minHeatTemperature: 700,
    minHoldSeconds: 20,
    maxCoolTemperature: 50,
    shelfLifeDays: 4,
  });
  const name = `Dairy ${randomUUID().slice(0, 8)}`;
  await send('post', '/processors', {
    name,
    address: 'Plot 1',
    licenceNumber: 'LIC-1',
    licenceExpiresOn: `${Number(today.slice(0, 4)) + 1}-12-31`,
    contactName: 'Kiran',
    phone: '9876501235',
    active: true,
  });
  const settings = await page.request.get(`${adminUrl}/api/v1/admin/quality-settings`);
  const { processors } = (await settings.json()) as { processors: { id: string; name: string }[] };
  const batch = await send('post', '/batches', {
    requestKey: randomUUID(),
    productId,
    processorId: processors.find((processor) => processor.name === name)!.id,
    reference: '',
    operator: 'Kiran',
    date: today,
    minute: 0,
    heatTemperature: 720,
    holdSeconds: 30,
    coolTemperature: 40,
    output: quantityMl,
    notes: '',
    milk: [{ collectionId: milk.id, quantityMl }],
  });
  const packed = await send('post', `/batches/${batch.id}/packs`, {
    requestKey: randomUUID(),
    packId,
    packs,
    packedOn: today,
    useBy: null,
  });
  const [pack] = packed.packs;
  await send('post', `/pack-batches/${pack.id}/decision`, {
    decision: 'RELEASED',
    version: pack.version,
  });
  return { batchId: batch.id as string, id: pack.id as string, number: pack.number as string };
}

/** Moves an order to a date after its cutoff, because a browser test cannot wait for that. */
export async function makeDue(orderId: string, date: string) {
  const client = new pg.Client({ connectionString: databaseUrl });
  await client.connect();
  await client.query(
    `UPDATE customer_order SET delivery_date = $2::date, cutoff_at = now() - interval '1 hour'
     WHERE id = $1`,
    [orderId, date],
  );
  await client.end();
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
