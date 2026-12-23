import { createHash, randomInt, randomUUID } from 'node:crypto';
import { addDays, businessDate, formatDate } from '@freshfactory/contracts';
import pg from 'pg';
import { adminUrl, customerUrl, databaseUrl } from './environment.js';
import { joinStaff } from './staff-login.js';
import { expect, test, uniqueEmail } from './support.js';

/** Adds an owner without touching other accounts, and returns the invitation link. */
async function inviteOwner(email: string): Promise<string> {
  const token = randomUUID();
  const client = new pg.Client({ connectionString: databaseUrl });
  await client.connect();
  await client.query(
    `INSERT INTO staff_invitation (id, email, role, token_hash, expires_at)
     VALUES ($1, $2, 'OWNER_ADMIN', $3, now() + interval '1 hour')`,
    [randomUUID(), email, createHash('sha256').update(token).digest('hex')],
  );
  await client.end();
  return `${adminUrl}/accept-invitation#token=${token}`;
}

test('owner publishes a product and an area, and a customer finds them', async ({
  page,
  browser,
}) => {
  test.setTimeout(90_000);
  const id = randomUUID().slice(0, 8);
  const productName = `Test milk ${id}`;
  // Areas are kept between local runs and a pincode can be in only one area.
  const pincode = String(randomInt(700_000, 799_999));
  const closedDate = addDays(businessDate(new Date()), 3);

  const email = uniqueEmail('owner');
  await joinStaff(page, await inviteOwner(email), email, 'Meera');

  await page.getByRole('link', { name: 'Products', exact: true }).click();
  await page.getByRole('button', { name: 'Add category' }).click();
  await page.getByLabel('Name').fill(`Milk ${id}`);
  await page.getByRole('button', { name: 'Save category' }).click();
  await expect(page.getByRole('button', { name: `Edit category Milk ${id}` })).toBeVisible();

  await page.getByRole('link', { name: 'Add product' }).click();
  await page.getByLabel('Name').fill(productName);
  await page.getByLabel('Category').selectOption({ label: `Milk ${id}` });
  await page.getByRole('button', { name: 'Save as draft' }).click();
  await expect(page.getByRole('heading', { name: productName })).toBeVisible();

  await page.getByRole('button', { name: 'Publish' }).click();
  await expect(page.getByRole('alert')).toBeVisible();

  await page.getByRole('button', { name: 'Add pack size' }).click();
  await page.getByLabel('Size', { exact: true }).fill('500');
  await page.getByLabel('SKU').fill(`T-${id}`);
  await page.getByRole('button', { name: 'Add pack', exact: true }).click();
  await page.getByRole('button', { name: 'Set price of 500 ml' }).click();
  await page.getByLabel('Price in rupees').fill('35.505');
  await page.getByRole('button', { name: 'Save price' }).click();
  await expect(page.getByLabel('Price in rupees')).toHaveAttribute('aria-invalid', 'true');
  await page.getByLabel('Price in rupees').fill('35.50');
  await page.getByRole('button', { name: 'Save price' }).click();
  await expect(page.getByText('₹35.50')).toBeVisible();

  await page.getByRole('button', { name: 'Set price of 500 ml' }).click();
  await page.getByLabel('Price in rupees').fill('40');
  await page.getByLabel('Starts').selectOption('later');
  await page.getByRole('button', { name: 'Save price' }).click();
  await expect(page.getByText(/₹40 from .*12:00 am/i)).toBeVisible();

  await page.getByRole('button', { name: 'Add photo' }).click();
  await page
    .getByLabel('Photo', { exact: true })
    .setInputFiles('apps/customer-web/public/icon-192.png');
  await page.getByRole('dialog').getByLabel('Description').fill('A bottle of milk');
  await page.getByRole('button', { name: 'Upload photo' }).click();
  await expect(page.getByRole('img', { name: 'A bottle of milk' })).toBeVisible();

  await page.getByRole('button', { name: 'Publish' }).click();
  await expect(page.getByText('Published', { exact: true })).toBeVisible();
  await page.screenshot({ path: test.info().outputPath('admin-product.png'), fullPage: true });

  await page.getByRole('link', { name: 'Delivery', exact: true }).click();
  await page.getByRole('link', { name: 'Add area' }).click();
  await page.getByLabel('Name').fill(`Area ${id}`);
  await page.getByLabel('Pincodes').fill(`${pincode}, 12`);
  await page.getByRole('button', { name: 'Save area' }).click();
  await expect(page.getByLabel('Pincodes')).toHaveAttribute('aria-invalid', 'true');
  await page.getByLabel('Pincodes').fill(pincode);
  await page.getByRole('button', { name: 'Save area' }).click();
  await page.getByRole('button', { name: 'Add slot' }).click();
  await page.getByRole('button', { name: 'Save slot' }).click();
  await page
    .getByRole('button', { name: `Morning on ${formatDate(closedDate)}: 50 orders` })
    .click();
  await page.getByLabel('On this date').selectOption('closed');
  await page.getByRole('button', { name: 'Save date' }).click();
  await expect(
    page.getByRole('button', { name: `Morning on ${formatDate(closedDate)}: Closed` }),
  ).toBeVisible();
  await page.screenshot({ path: test.info().outputPath('admin-area.png'), fullPage: true });

  const shop = await (
    await browser.newContext({ baseURL: customerUrl, viewport: { width: 390, height: 844 } })
  ).newPage();
  await shop.goto('/');
  await shop.getByLabel('Your delivery pincode').fill('999999');
  await shop.getByRole('button', { name: 'Check' }).click();
  await expect(shop.getByText('We do not deliver to 999999 yet')).toBeVisible();
  await shop.getByRole('button', { name: 'Change pincode' }).click();
  await shop.getByLabel('Your delivery pincode').fill(pincode);
  await shop.getByRole('button', { name: 'Check' }).click();
  await expect(shop.getByText(`We deliver to ${pincode}`)).toBeVisible();
  await shop.screenshot({ path: test.info().outputPath('shop-home.png') });

  await shop.getByRole('link', { name: productName }).click();
  await expect(shop.getByRole('heading', { name: productName })).toBeVisible();
  await expect(shop.getByText('₹35.50')).toBeVisible();
  await expect(shop.getByText('₹40')).toHaveCount(0);
  const photo = shop.getByRole('img', { name: 'A bottle of milk' });
  await expect(photo).toHaveJSProperty('complete', true);
  expect(await photo.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBeGreaterThan(0);
  await shop.screenshot({ path: test.info().outputPath('shop-product.png'), fullPage: true });

  await shop.getByRole('link', { name: 'See delivery times' }).click();
  const closedDay = shop.getByRole('listitem').filter({
    has: shop.getByRole('heading', { name: formatDate(closedDate) }),
  });
  await expect(closedDay).toContainText('Closed on this date');
  await expect(shop.getByText(/^Open until/).first()).toBeVisible();
  await shop.screenshot({ path: test.info().outputPath('shop-times.png'), fullPage: true });

  await page.getByRole('link', { name: 'Products', exact: true }).click();
  await page.getByRole('link', { name: productName }).click();
  await page.getByRole('button', { name: 'Hide from customers' }).click();
  await expect(page.getByRole('button', { name: 'Publish' })).toBeVisible();
  await shop.goto('/');
  await expect(shop.getByRole('heading', { name: 'Products' })).toBeVisible();
  await expect(shop.getByRole('link', { name: productName })).toHaveCount(0);

  await page.getByRole('link', { name: 'Audit log' }).click();
  await expect(page.getByRole('listitem').first()).toContainText(
    `Changed status of ${productName}`,
  );
  await page.screenshot({ path: test.info().outputPath('admin-audit.png') });
});
