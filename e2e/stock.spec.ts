import { randomUUID } from 'node:crypto';
import { addDays, businessDate } from '@freshfactory/contracts';
import { customerUrl } from './environment.js';
import { makeDue, openShop, releasePacks, signUp } from './shop.js';
import { invite, joinStaff } from './staff-login.js';
import { expect, test, uniqueEmail } from './support.js';

// Other tests prepare the orders of today, so this one fills those of tomorrow.
const tomorrow = addDays(businessDate(new Date()), 1);

test('stock is planned, put into orders and written off', async ({ page, browser }) => {
  test.setTimeout(240_000);
  const capture = (file: string) =>
    page.screenshot({ path: test.info().outputPath(`${file}.png`), fullPage: true });
  const email = uniqueEmail('owner');
  await joinStaff(page, await invite(email), email, 'Olga Owner');
  const nav = page.getByRole('navigation', { name: 'Main' });
  const dialog = page.getByRole('dialog');
  const shop = await openShop(page);
  const { name: product, packId, slotId, pincode } = shop;
  const id = randomUUID().slice(0, 8);
  const fitsPhone = async () =>
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
      390,
    );

  const phone = await (await browser.newContext({ baseURL: customerUrl })).newPage();
  await phone.goto('/account');
  await signUp(phone);
  await expect(phone.getByRole('link', { name: 'Account' })).toBeVisible();
  const post = async (path: string, data: object) => {
    const response = await phone.request.post(`${customerUrl}/api/v1${path}`, { data });
    expect(response.ok(), `${path}: ${await response.text()}`).toBe(true);
    return response.json();
  };
  const address = await post('/me/addresses', {
    recipientName: 'Asha Rao',
    phone: '9876543210',
    line1: '4B Lake View',
    city: 'Bengaluru',
    pincode,
  });
  const order = await post('/orders', {
    checkoutKey: randomUUID(),
    items: [{ packId, quantity: 2 }],
    addressId: address.id,
    date: addDays(tomorrow, 2),
    slotId,
    expectedTotalPaise: 7100,
  });
  await post(`/orders/${order.id}/payment`, {});
  await post(`/orders/${order.id}/payment/test`, { outcome: 'success' });
  await makeDue(order.id, tomorrow);

  // Without packs, the dashboard and the plan show what is missing.
  await page.goto('/');
  await expect(page.getByText(`2 x ${product}, 500 ml missing`)).toBeVisible();
  await capture('home');
  await nav.getByRole('link', { name: 'Stock' }).click();
  await page.getByRole('link', { name: 'What to make' }).click();
  await expect(page.getByRole('row').filter({ hasText: product })).toContainText('2 missing');
  await capture('plan');

  // A material is received, planned and used in a batch.
  await page.getByRole('link', { name: 'Packs', exact: true }).click();
  await page.getByRole('button', { name: 'Add place' }).click();
  await dialog.getByLabel('Name').fill(`Cold room ${id}`);
  await dialog.getByRole('button', { name: 'Save place' }).click();
  await expect(dialog).toBeHidden();
  await page.getByRole('link', { name: 'Materials', exact: true }).click();
  await page.getByRole('button', { name: 'Add material' }).click();
  await dialog.getByLabel('Name').fill(`Bottles ${id}`);
  await dialog.getByLabel('Measured in').selectOption('PIECE');
  await dialog.getByLabel('Warn below, in pieces').fill('100');
  await dialog.getByRole('button', { name: 'Save material' }).click();
  await expect(dialog).toBeHidden();
  await page.getByRole('button', { name: `Receive Bottles ${id}` }).click();
  await dialog.getByLabel('Amount in pieces').fill('40');
  await dialog.getByRole('button', { name: 'Save' }).click();
  await expect(dialog.getByLabel('Supplier', { exact: true })).toBeFocused();
  await dialog.getByLabel('Supplier', { exact: true }).fill('Glass House');
  await dialog.getByLabel('Storage place').selectOption({ label: `Cold room ${id}` });
  await dialog.getByRole('button', { name: 'Save' }).click();
  await expect(dialog).toBeHidden();
  await page.getByRole('button', { name: `Change recipe of ${product}` }).click();
  await dialog.getByRole('button', { name: 'Add a line' }).click();
  await dialog.getByLabel('Material').selectOption({ label: `Bottles ${id}, in pieces` });
  await dialog.getByLabel('Amount').fill('1');
  await dialog.getByLabel('For each').selectOption({ label: 'pack of 500 ml' });
  await capture('recipe');
  await dialog.getByRole('button', { name: 'Save recipe' }).click();
  await expect(page.getByText(`1 pieces of Bottles ${id} for each pack of 500 ml`)).toBeVisible();
  await capture('materials');

  const packs = await releasePacks(page, shop, 5);
  await page.goto(`/batches/${packs.batchId}`);
  await page.getByRole('button', { name: 'Record materials' }).click();
  await dialog.getByRole('button', { name: 'Add by-product' }).click();
  await dialog.getByLabel('By-product').fill('Cream');
  await dialog.getByLabel('Amount').fill('0.2');
  await dialog.getByLabel('What happened to it').fill('Sold');
  await capture('batch-materials');
  await dialog.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByText('200 ml produced')).toBeVisible();
  await expect(page.getByText('Released', { exact: true }).first()).toBeVisible();
  await capture('batch');

  // One button puts the packs into the orders.
  await page.goto(`/preparation?date=${tomorrow}`);
  await page.getByRole('button', { name: 'Fill orders from stock' }).click();
  // Orders of other tests may be filled too, so only this product is checked.
  await expect(page.getByText(/packs were put into orders\./)).toBeVisible();
  const slot = page.getByRole('region').filter({ hasText: product });
  await expect(slot.getByText('All 2 packs have a batch.')).toBeVisible();
  await capture('preparation');

  // On a phone, packs are moved and written off. Those in orders stay.
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/stock');
  await page.getByRole('button', { name: `Move ${packs.number}` }).click();
  await dialog.getByLabel('Storage place').selectOption({ label: `Cold room ${id}` });
  await dialog.getByRole('button', { name: 'Save place' }).click();
  await expect(page.getByText(`Cold room ${id}`).first()).toBeVisible();
  await fitsPhone();
  await capture('stock-phone');
  await page.getByRole('button', { name: `Write off ${packs.number}` }).click();
  await dialog.getByLabel('What happened').selectOption('DAMAGED');
  await dialog.getByLabel('How many packs').fill('4');
  await dialog.getByLabel('Reason').fill(`Crate ${id} fell`);
  await dialog.getByRole('button', { name: 'Write off' }).click();
  await expect(dialog.getByText(/^Only 3 packs can be written off/)).toBeVisible();
  await dialog.getByLabel('How many packs').fill('3');
  await dialog.getByRole('button', { name: 'Write off' }).click();
  await expect(dialog).toBeHidden();
  await page.getByRole('link', { name: 'Written off' }).click();
  await expect(page.getByText(`Crate ${id} fell`)).toBeVisible();
  await page.getByRole('button', { name: `Put back ${packs.number}` }).click();
  await dialog.getByLabel('How many packs').fill('1');
  await dialog.getByLabel('Reason').fill(`One of ${id} was fine`);
  await dialog.getByRole('button', { name: 'Put back' }).click();
  await expect(page.getByText(`One of ${id} was fine`)).toBeVisible();
  await expect(page.getByText(`3 packs of ${product}`)).toBeVisible();
  await fitsPhone();
  await capture('written-off-phone');
  for (const path of ['bulk', 'materials', 'plan']) {
    await page.goto(`/stock/${path}`);
    await expect(page.getByRole('heading', { name: 'Stock', exact: true })).toBeVisible();
    await fitsPhone();
  }
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto('/stock');
  await expect(page.getByRole('link', { name: packs.number })).toBeVisible();
  await capture('stock');
  await page.goto('/stock/bulk');
  await expect(page.getByRole('row').filter({ hasText: product })).toContainText('1 litre');
  await capture('bulk');
  await nav.getByRole('link', { name: 'Audit log' }).click();
  await expect(page.getByText('Put back stock of').first()).toBeVisible();
  await capture('audit');
});
