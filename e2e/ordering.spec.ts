import { randomInt, randomUUID } from 'node:crypto';
import { addDays, businessDate, formatDate } from '@freshfactory/contracts';
import type { Page } from '@playwright/test';
import { adminUrl, customerUrl } from './environment.js';
import { inviteOwner, joinStaff } from './staff-login.js';
import { expect, readEmail, test, uniqueEmail } from './support.js';

/** Creates a product and an area through the API, because catalogue.spec.ts covers those screens. */
async function openShop(page: Page) {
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
  await send('post', `/zones/${zone.id}/slots`, {
    name: 'Morning',
    startMinute: 360,
    endMinute: 480,
    weekdays: [0, 1, 2, 3, 4, 5, 6],
    capacity: 50,
    cutoffDaysBefore: 1,
    cutoffMinute: 1260,
    active: true,
  });
  return { name, pincode };
}

test('customer orders, pays, cancels, and staff refund an order', async ({ page, browser }) => {
  test.setTimeout(120_000);
  const ownerEmail = uniqueEmail('owner');
  await joinStaff(page, await inviteOwner(ownerEmail), ownerEmail, 'Meera');
  const { name, pincode } = await openShop(page);
  const day = formatDate(addDays(businessDate(new Date()), 3));

  const shop = await (
    await browser.newContext({ baseURL: customerUrl, viewport: { width: 390, height: 844 } })
  ).newPage();
  const capture = (file: string) =>
    shop.screenshot({ path: test.info().outputPath(`${file}.png`), fullPage: true });

  // The cart works before signing in and survives a reload.
  await shop.goto('/');
  await shop.getByRole('link', { name }).click();
  await shop.getByRole('button', { name: 'Add 500 ml' }).click();
  await shop.getByRole('button', { name: 'One more 500 ml' }).click();
  await shop.reload();
  await shop.getByRole('link', { name: 'Go to cart' }).click();
  await expect(shop.getByText('Total').locator('..')).toContainText('₹71');
  await capture('cart');
  await shop.getByRole('link', { name: 'Choose delivery' }).click();

  const email = uniqueEmail('asha');
  await shop.getByLabel('Email').fill(email);
  await shop.getByRole('button', { name: 'Email me a code' }).click();
  await shop.getByLabel('Code').fill(/\b\d{6}\b/.exec(await readEmail(email))![0]);
  await shop.getByRole('button', { name: 'Sign in' }).click();
  await shop.getByLabel('Name').fill('Asha Rao');
  await shop.getByLabel('Mobile number').fill('98765 43210');
  await shop.getByRole('checkbox').check();
  await shop.getByRole('button', { name: 'Continue' }).click();

  // Checkout asks for a first address.
  await shop.getByLabel('Flat, house or building').fill('4B Lake View');
  await shop.getByLabel('City').fill('Bengaluru');
  await shop.getByLabel('Pincode').fill(pincode);
  await shop.getByRole('button', { name: 'Save address' }).click();
  await expect(shop.getByRole('button', { name: 'Pay ₹71' })).toBeDisabled();
  await shop.getByRole('radio', { name: `${day}, Morning` }).check();
  await capture('checkout');
  await shop.getByRole('button', { name: 'Pay ₹71' }).click();

  // A failed payment can be tried again.
  await expect(shop.getByRole('dialog', { name: 'Test payment' })).toBeVisible();
  await capture('test-payment');
  await shop.getByRole('button', { name: 'Fail the payment' }).click();
  await expect(shop.getByRole('alert')).toContainText('The payment did not go through');
  await capture('failed');
  await shop.getByRole('button', { name: 'Try again: pay ₹71' }).click();
  await shop.getByRole('button', { name: 'Pay successfully' }).click();
  await expect(shop.getByText('We received ₹71.')).toBeVisible();
  await expect(shop.getByRole('link', { name: 'Cart', exact: true })).toBeVisible();
  await capture('confirmed');
  const firstNumber = (await shop.getByRole('heading', { level: 1 }).textContent())!.slice(6);
  await readEmail(email, 'We received ₹71.');

  // Cancelling returns the money without anyone's help.
  await shop.getByRole('button', { name: 'Cancel order' }).click();
  await shop.getByRole('button', { name: 'Yes, cancel it' }).click();
  await expect(shop.getByText(/refund of ₹71 is on its way|We returned ₹71/)).toBeVisible();
  await expect(shop.getByText('We returned ₹71.')).toBeVisible({ timeout: 30_000 });

  // Ordering again, with a payment the bank confirms later.
  await shop.getByRole('button', { name: 'Order again' }).click();
  await shop.getByRole('link', { name: 'Choose delivery' }).click();
  await shop.getByRole('radio', { name: `${day}, Morning` }).check();
  await shop.getByRole('button', { name: 'Pay ₹71' }).click();
  await shop.getByRole('button', { name: 'Pay, but confirm 20 seconds later' }).click();
  await expect(shop.getByText('Checking your payment')).toBeVisible();
  await expect(shop.getByText('We received ₹71.')).toBeVisible({ timeout: 40_000 });
  const number = (await shop.getByRole('heading', { level: 1 }).textContent())!.slice(6);
  expect(number).not.toBe(firstNumber);

  await page.getByRole('link', { name: 'Orders', exact: true }).click();
  await page.getByLabel('Order number').fill(number.toLowerCase());
  await page.getByRole('button', { name: 'Find' }).click();
  await expect(page.getByRole('row')).toHaveCount(2);
  await page.screenshot({ path: test.info().outputPath('admin-orders.png'), fullPage: true });
  await page.getByRole('link', { name: number }).click();
  await page.getByRole('button', { name: 'Cancel order' }).click();
  await page.getByRole('button', { name: 'Cancel and refund' }).click();
  await expect(page.getByLabel('Reason')).toHaveAttribute('aria-invalid', 'true');
  await page.getByLabel('Reason').fill('Delivery van broke down');
  await page.getByRole('button', { name: 'Cancel and refund' }).click();
  await expect(page.getByText('Refund completed, ₹71')).toBeVisible({ timeout: 30_000 });
  await page.screenshot({ path: test.info().outputPath('admin-order.png'), fullPage: true });

  await shop.reload();
  await expect(shop.getByText('We returned ₹71.')).toBeVisible();
  await expect(shop.getByText('Delivery van')).toHaveCount(0);
  await shop.getByRole('link', { name: 'All orders' }).click();
  await expect(shop.getByText('Cancelled')).toHaveCount(2);
  await shop.getByRole('link', { name: /^Messages/ }).click();
  await expect(shop.getByText(`Refund for order ${number}`)).toBeVisible();
  await capture('messages');
});
