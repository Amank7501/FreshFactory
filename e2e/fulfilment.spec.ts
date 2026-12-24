import { randomUUID } from 'node:crypto';
import { addDays, businessDate } from '@freshfactory/contracts';
import pg from 'pg';
import { adminUrl, customerUrl, databaseUrl } from './environment.js';
import { openShop, signUp } from './shop.js';
import { invite, joinStaff } from './staff-login.js';
import { expect, readEmail, test, uniqueEmail } from './support.js';

/** Makes the order due today, because a browser test cannot wait for the cutoff to pass. */
async function makeDueToday(id: string) {
  const client = new pg.Client({ connectionString: databaseUrl });
  await client.connect();
  await client.query(
    `UPDATE customer_order SET delivery_date = $2::date, cutoff_at = now() - interval '1 hour'
     WHERE id = $1`,
    [id, businessDate(new Date())],
  );
  await client.end();
}

// A 1 by 1 pixel image.
const photo = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64',
);

test('an order is prepared and delivered, and a problem is solved with a refund', async ({
  page,
  browser,
}) => {
  test.setTimeout(180_000);
  const capture = (target: typeof page, file: string) =>
    target.screenshot({ path: test.info().outputPath(`${file}.png`), fullPage: true });

  const ownerEmail = uniqueEmail('owner');
  await joinStaff(page, await invite(ownerEmail), ownerEmail, 'Meera');
  const { packId, slotId, pincode } = await openShop(page);

  // The cart and checkout screens are covered by ordering.spec.ts, so this order uses the API.
  const phone = await (
    await browser.newContext({ baseURL: customerUrl, viewport: { width: 390, height: 844 } })
  ).newPage();
  await phone.goto('/account');
  const email = await signUp(phone);
  await expect(phone.getByRole('link', { name: 'Account' })).toBeVisible();
  const send = async (path: string, data: object) => {
    const response = await phone.request.post(`${customerUrl}/api/v1${path}`, { data });
    expect(response.ok(), `${path}: ${await response.text()}`).toBe(true);
    return response.json();
  };
  const address = await send('/me/addresses', {
    recipientName: 'Asha Rao',
    phone: '9876543210',
    line1: '4B Lake View',
    city: 'Bengaluru',
    pincode,
  });
  const order = await send('/orders', {
    checkoutKey: randomUUID(),
    items: [{ packId, quantity: 2 }],
    addressId: address.id,
    date: addDays(businessDate(new Date()), 3),
    slotId,
    expectedTotalPaise: 7100,
  });
  await send(`/orders/${order.id}/payment`, {});
  await send(`/orders/${order.id}/payment/test`, { outcome: 'success' });
  await makeDueToday(order.id);

  // The dashboard leads to the order, which moves through every step.
  await page.goto('/');
  await expect(page.getByRole('heading', { name: /^Today/ })).toBeVisible();
  await page.getByRole('row').filter({ hasText: 'Morning' }).first().waitFor();
  await capture(page, 'dashboard');
  await page.goto(`/preparation?date=${businessDate(new Date())}`);
  await expect(page.getByText('Orders are closed.').first()).toBeVisible();
  await capture(page, 'preparation');
  await page.goto(`/orders?slotId=${slotId}&status=CONFIRMED`);
  await page.getByLabel(`Choose ${order.number}`).check();
  await capture(page, 'queue');
  await page.getByRole('button', { name: 'Mark 1 as preparing' }).click();
  await page.getByRole('button', { name: 'Yes, mark them' }).click();
  await expect(page.getByText('No order matches this search.')).toBeVisible();

  await page.goto('/orders');
  await page.getByLabel('Order number or customer').fill(email);
  await page.getByRole('button', { name: 'Find' }).click();
  await expect(page.getByRole('row')).toHaveCount(2);
  expect(page.url()).not.toContain('example.com');
  await page.getByRole('link', { name: order.number }).click();
  await page.getByRole('button', { name: 'Mark as packed' }).click();
  await page.getByRole('button', { name: 'Yes, mark it' }).click();
  await expect(page.getByRole('dialog', { name: 'Marked as packed' })).toContainText('batch');
  await page.getByRole('button', { name: 'Close' }).click();
  await expect(page.getByText(/^Packed, placed/)).toBeVisible();
  await phone.goto(`/orders/${order.id}`);
  await expect(phone.getByText('Your order is packed and waiting for delivery.')).toBeVisible();
  await page.getByRole('button', { name: 'Mark as delivered' }).click();
  await page.getByRole('button', { name: 'Yes, mark it' }).click();
  await expect(page.getByText(/^Delivered, placed/)).toBeVisible();
  await readEmail(email, 'Report a problem');

  // The customer reports a problem with a photo.
  await phone.reload();
  await expect(phone.getByText('Order delivered')).toBeVisible();
  await phone.getByRole('link', { name: 'Report a problem' }).click();
  await phone.getByRole('button', { name: 'Send' }).click();
  await expect(phone.getByText('Choose what went wrong.')).toBeVisible();
  await phone.getByLabel('What went wrong?').selectOption('DAMAGED');
  await expect(phone.getByText('Choose what went wrong.')).toHaveCount(0);
  await phone.getByLabel('Tell us more').fill('One packet was torn and leaking.');
  await capture(phone, 'report');
  await phone.getByRole('button', { name: 'Send' }).click();
  await expect(phone.getByText('We have your report.')).toBeVisible();
  await phone
    .getByLabel('Add a photo')
    .setInputFiles({ name: 'torn.png', mimeType: 'image/png', buffer: photo });
  await expect(phone.getByAltText('Your photo 1')).toBeVisible();

  // Support answers and asks for a refund, but cannot approve it.
  const desk = await (await browser.newContext({ baseURL: adminUrl })).newPage();
  const supportEmail = uniqueEmail('support');
  await joinStaff(desk, await invite(supportEmail, 'SUPPORT'), supportEmail, 'Ravi');
  await expect(desk.getByRole('heading', { name: 'Sales' })).toHaveCount(0);
  await desk.goto(`/orders/${order.id}`);
  await expect(desk.getByRole('button', { name: 'Cancel order' })).toHaveCount(0);
  await desk.getByRole('link', { name: /^T-/ }).click();
  await expect(desk.getByAltText('From the customer, 1 of 1')).toBeVisible();
  await desk.getByLabel('Only for staff').check();
  await desk.getByLabel('Staff note').fill('Check the packing line');
  await desk.getByRole('button', { name: 'Save note' }).click();
  await expect(desk.getByText('Ravi, staff note')).toBeVisible();
  await desk.getByLabel('Only for staff').uncheck();
  await desk
    .getByLabel('Reply to the customer')
    .fill('Sorry about that. We are arranging a refund.');
  await desk.getByRole('button', { name: 'Send reply' }).click();
  await expect(desk.getByText('Ravi, to the customer')).toBeVisible();
  await desk.getByRole('button', { name: 'Ask for a refund' }).click();
  await desk.getByLabel('Amount in rupees').fill('100');
  await desk.getByLabel('Reason').fill('One of two packets leaked');
  await desk.getByRole('button', { name: 'Send request' }).click();
  await expect(desk.getByRole('alert')).toContainText('Only ₹71');
  await desk.getByLabel('Amount in rupees').fill('35.50');
  await desk.getByRole('button', { name: 'Send request' }).click();
  await expect(desk.getByText('₹35.50 refund waiting for a decision')).toBeVisible();
  await capture(desk, 'ticket');
  await desk.goto('/refund-requests');
  await expect(desk.getByText('One of two packets leaked').first()).toBeVisible();
  await expect(desk.getByRole('button', { name: 'Approve' })).toHaveCount(0);

  // The owner approves, and also sends a replacement.
  await page.goto('/refund-requests');
  const request = page.getByRole('listitem').filter({ hasText: order.number });
  await capture(page, 'refund-requests');
  await request.getByRole('button', { name: 'Approve' }).click();
  await page.getByRole('button', { name: 'Return the money' }).click();
  await expect(request).toHaveCount(0);
  await page.goto(`/orders/${order.id}`);
  await expect(page.getByText('Refund completed, ₹35.50')).toBeVisible({ timeout: 30_000 });
  await page.getByRole('button', { name: 'Send a replacement' }).click();
  await page.getByLabel(/500 ml/).fill('1');
  await page.getByLabel('Reason').fill('Goodwill');
  await capture(page, 'replacement');
  await page.getByRole('button', { name: 'Send replacement' }).click();
  await expect(page.getByText('Free replacement ordered')).toBeVisible();
  await capture(page, 'delivered-order');

  // The refund shows on the ticket before it is solved.
  await phone.reload();
  await expect(phone.getByText('We returned ₹35.50. Your bank')).toBeVisible();

  await desk.goBack();
  await desk.getByRole('button', { name: 'Solve' }).click();
  await desk.getByLabel('Result').fill('We returned ₹35.50 and sent a new packet.');
  await desk.getByRole('button', { name: 'Solve and tell the customer' }).click();
  await expect(desk.getByRole('button', { name: 'Reopen' })).toBeVisible();

  // The customer sees the outcome, and none of the internal notes.
  await phone.reload();
  await expect(phone.getByText('We returned ₹35.50 and sent a new packet.')).toBeVisible();
  await expect(phone.getByText('packing line')).toHaveCount(0);
  await capture(phone, 'solved');
  await phone.getByRole('link', { name: `Order ${order.number}` }).click();
  await expect(phone.getByText('We returned ₹35.50.')).toBeVisible();
  await capture(phone, 'delivered');
  await phone.getByRole('link', { name: /^FF-/ }).click();
  await expect(phone.getByText('You have nothing to pay.')).toBeVisible();

  await page.getByRole('link', { name: 'Audit log' }).click();
  await expect(page.getByText(`Approved a refund on order ${order.number}`)).toBeVisible();
  await expect(page.getByText(`Sent a free replacement for order ${order.number}`)).toBeVisible();
});
