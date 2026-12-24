import { randomUUID } from 'node:crypto';
import { addDays, businessDate } from '@freshfactory/contracts';
import pg from 'pg';
import { adminUrl, customerUrl, databaseUrl } from './environment.js';
import { openShop, signUp } from './shop.js';
import { invite, joinStaff } from './staff-login.js';
import { expect, readEmail, test, uniqueEmail } from './support.js';

const today = businessDate(new Date());

/** Makes the order due today, because a browser test cannot wait for the cutoff to pass. */
async function makeDueToday(id: string) {
  const client = new pg.Client({ connectionString: databaseUrl });
  await client.connect();
  await client.query(
    `UPDATE customer_order SET delivery_date = $2::date, cutoff_at = now() - interval '1 hour'
     WHERE id = $1`,
    [id, today],
  );
  await client.end();
}

test('milk becomes released packs, and a recall finds the customer', async ({ page, browser }) => {
  test.setTimeout(240_000);
  const capture = (file: string) =>
    page.screenshot({ path: test.info().outputPath(`${file}.png`), fullPage: true });
  const email = uniqueEmail('owner');
  await joinStaff(page, await invite(email), email, 'Olga Owner');
  const nav = page.getByRole('navigation', { name: 'Main' });
  const dialog = page.getByRole('dialog');
  const { name: product, packId, slotId, pincode } = await openShop(page);

  // The milk and order screens have their own tests, so these records use the API.
  const send = async (method: 'post' | 'put', path: string, data: object) => {
    const response = await page.request[method](`${adminUrl}/api/v1/admin${path}`, { data });
    expect(response.ok(), `${path}: ${await response.text()}`).toBe(true);
    return response.json();
  };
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
    quantityMl: 10_000,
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

  const phone = await (await browser.newContext({ baseURL: customerUrl })).newPage();
  await phone.goto('/account');
  const customerEmail = await signUp(phone);
  await expect(phone.getByRole('link', { name: 'Account' })).toBeVisible();
  const order = await (async () => {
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
    const placed = await post('/orders', {
      checkoutKey: randomUUID(),
      items: [{ packId, quantity: 2 }],
      addressId: address.id,
      date: addDays(today, 3),
      slotId,
      expectedTotalPaise: 7100,
    });
    await post(`/orders/${placed.id}/payment`, {});
    await post(`/orders/${placed.id}/payment/test`, { outcome: 'success' });
    await makeDueToday(placed.id);
    return placed;
  })();

  // Quality settings.
  const processor = `Dairy ${randomUUID().slice(0, 8)}`;
  await nav.getByRole('link', { name: 'Quality settings' }).click();
  await page.getByRole('button', { name: `Set rules for ${product}` }).click();
  await dialog.getByLabel('Heat to at least, in °C').fill('70');
  await dialog.getByLabel('For at least, in seconds').fill('20');
  await dialog.getByLabel('Cool to at most, in °C').fill('5');
  await dialog.getByLabel('Shelf life in days after packing').fill('4');
  await dialog.getByRole('button', { name: 'Save rules' }).click();
  await expect(dialog).toBeHidden();
  await page.getByRole('button', { name: 'Add test' }).click();
  await dialog.getByLabel('Product').selectOption({ label: product });
  await dialog.getByLabel('Name').fill(`Acidity of ${product}`);
  await dialog.getByLabel('How it is measured').fill('Titration');
  await dialog.getByLabel('Unit').fill('%');
  await dialog.getByRole('button', { name: 'Save test' }).click();
  await expect(dialog.getByText('Enter at least one limit.')).toBeVisible();
  await dialog.getByLabel('Highest allowed').fill('0.15');
  await dialog.getByRole('button', { name: 'Save test' }).click();
  await expect(dialog).toBeHidden();
  await page.getByRole('button', { name: 'Add processor' }).click();
  await dialog.getByLabel('Name', { exact: true }).fill(processor);
  await dialog.getByLabel('Address').fill('Plot 1');
  await dialog.getByLabel('Licence number').fill('LIC-1');
  await dialog.getByLabel('Licence expires on').fill(addDays(today, 200));
  await dialog.getByLabel('Contact person').fill('Kiran');
  await dialog.getByLabel('Mobile number').fill('98765 01235');
  await dialog.getByRole('button', { name: 'Save processor' }).click();
  await expect(page.getByText(processor)).toBeVisible();
  await capture('quality-settings');

  // Recording a batch works on a phone.
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/batches/new');
  await page.getByLabel('Product').selectOption({ label: product });
  await page.getByLabel(`Litres from ${milk.number}`).fill('8');
  await page.getByLabel('Processor', { exact: true }).selectOption({ label: processor });
  await page.getByLabel('Responsible person').fill('Kiran');
  await page.getByLabel('Time').fill('00:00');
  await page.getByLabel('Heated to °C').fill('72');
  await page.getByLabel('For seconds').fill('30');
  await page.getByLabel('Produced, in litres').fill('7.5');
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  await capture('batch-form-phone');
  await page.getByRole('button', { name: 'Save batch' }).click();
  await expect(page.getByRole('heading', { name: product })).toBeVisible();
  await page.getByRole('button', { name: 'Add packs' }).click();
  await dialog.getByLabel('Number of packs').fill('10');
  await dialog.getByLabel('Code on the pack').fill('LOT-7');
  await dialog.getByRole('button', { name: 'Save packs' }).click();
  await expect(page.getByText('The cooling temperature is missing.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Release' })).toBeHidden();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  await capture('batch-phone');
  await page.setViewportSize({ width: 1280, height: 800 });

  await page.getByRole('link', { name: 'Correct or complete' }).click();
  await page.getByLabel('Cooled to °C').fill('4');
  await page.getByRole('button', { name: 'Save correction' }).click();
  await page.getByRole('button', { name: 'Record a test' }).click();
  await dialog.getByLabel('Result in %').fill('0.14');
  await dialog.getByLabel('Time').fill('00:00');
  await dialog.getByLabel('Tested by').fill('Lab person');
  await dialog.getByRole('button', { name: 'Save result' }).click();
  await expect(page.getByText('0.14 %, passed')).toBeVisible();
  await page.getByRole('button', { name: 'Release' }).click();
  await dialog.getByRole('button', { name: 'Release' }).click();
  await expect(page.getByText('Released', { exact: true }).first()).toBeVisible();
  await capture('batch-released');
  const packNumber = /PK-\w+/.exec(await page.getByText(/PK-\w+, code LOT-7/).innerText())![0];

  // The packs go into the order of the slot.
  await page.goto(`/preparation?date=${today}`);
  const choice = page.getByLabel(new RegExp(`^Batch for ${product}`));
  await choice.selectOption({ index: 0 });
  await page.locator('form').filter({ has: choice }).getByRole('button', { name: 'Link' }).click();
  await expect(page.getByText('2 packs linked.')).toBeVisible();
  await capture('preparation');
  await page.goto(`/orders/${order.id}`);
  await expect(page.getByRole('link', { name: packNumber })).toBeVisible();
  for (const step of ['preparing', 'packed']) {
    await page.getByRole('button', { name: `Mark as ${step}` }).click();
    await dialog.getByRole('button').last().click();
    await expect(dialog).toBeHidden();
  }

  // A recall starts from the milk and finds the order.
  await page.goto(`/collections/${milk.id}`);
  await page.getByRole('button', { name: 'Start a recall' }).click();
  await dialog.getByLabel('Reason').fill('Late laboratory report');
  await dialog.getByRole('button', { name: 'Start recall' }).click();
  const affected = page.getByRole('region', { name: 'Affected orders', exact: true });
  await expect(affected.getByRole('row').filter({ hasText: order.number })).toContainText(
    customerEmail,
  );
  await page.getByRole('button', { name: 'Message customers' }).click();
  await dialog.getByLabel('Title').fill('Please do not use this milk');
  await dialog.getByLabel('Message').fill('Please throw it away. We will return your money.');
  await dialog.getByRole('button', { name: 'Send to 1 customer' }).click();
  await expect(page.getByText('Message sent to customers')).toBeVisible();
  expect(await readEmail(customerEmail, 'Please throw it away')).toContain(order.number);
  await page.getByRole('button', { name: `Count ${packNumber}` }).click();
  await dialog.getByLabel('Destroyed').fill('8');
  await dialog.getByLabel('Not recovered').fill('2');
  await dialog.getByRole('button', { name: 'Save count' }).click();
  await expect(dialog).toBeHidden();
  await capture('recall');
  await page.getByRole('button', { name: 'Close recall' }).click();
  await dialog.getByLabel('What happened').fill('All packs are accounted for.');
  await dialog.getByRole('button', { name: 'Close recall' }).click();
  await expect(page.getByRole('heading', { name: /closed$/ })).toBeVisible();

  await nav.getByRole('link', { name: 'Trace & recall' }).click();
  await page.getByLabel('Milk, batch, pack or order number').fill(order.number);
  await page.getByRole('button', { name: 'Trace' }).click();
  await expect(page.getByRole('link', { name: milk.number })).toBeVisible();
  await capture('trace');
  await page.goto('/');
  await expect(page.getByRole('link', { name: packNumber })).toBeVisible();
  await capture('home');
  await nav.getByRole('link', { name: 'Audit log' }).click();
  await expect(page.getByText('Closed recall').first()).toBeVisible();
  await capture('audit');
});
