import { addDays, businessDate, formatDate } from '@freshfactory/contracts';
import pg from 'pg';
import { customerUrl, databaseUrl } from './environment.js';
import { openShop, signUp } from './shop.js';
import { invite, joinStaff } from './staff-login.js';
import { expect, readEmail, test, uniqueEmail } from './support.js';

/** Closes one delivery now, because a browser test cannot wait for the cutoff to pass. */
async function closeDelivery(planId: string, date: string) {
  const client = new pg.Client({ connectionString: databaseUrl });
  await client.connect();
  const { rowCount } = await client.query(
    `UPDATE subscription_delivery SET cutoff_at = now()
     WHERE subscription_id = $1 AND date = $2::date`,
    [planId, date],
  );
  await client.end();
  expect(rowCount).toBe(1);
}

test('a plan is paid from the balance, delivered, planned for, and stopped', async ({
  page,
  browser,
}) => {
  test.setTimeout(240_000);
  const ownerEmail = uniqueEmail('owner');
  await joinStaff(page, await invite(ownerEmail), ownerEmail, 'Meera');
  const { name, pincode } = await openShop(page);
  const day = (n: number) => addDays(businessDate(new Date()), n);
  const label = (n: number) => formatDate(day(n));

  const phone = await (
    await browser.newContext({ baseURL: customerUrl, viewport: { width: 390, height: 844 } })
  ).newPage();
  const capture = (target: typeof page, file: string) =>
    target.screenshot({ path: test.info().outputPath(`${file}.png`), fullPage: true });

  // Signing in on the way to a plan leads back to it.
  await phone.goto('/');
  await phone.getByRole('link', { name }).click();
  await phone.getByRole('link', { name: 'Get this delivered regularly' }).click();
  const email = await signUp(phone);
  await phone.getByLabel('Flat, house or building').fill('4B Lake View');
  await phone.getByLabel('City').fill('Bengaluru');
  await phone.getByLabel('Pincode').fill(pincode);
  await phone.getByRole('button', { name: 'Save address' }).click();
  await phone.getByLabel('Packs for each delivery').fill('2');
  await phone.getByLabel('Start from').fill(day(2));
  await expect(phone.getByText('₹71 for each delivery')).toBeVisible();
  await capture(phone, 'new-plan');
  await phone.getByRole('button', { name: 'Start plan' }).click();
  await expect(phone.getByText('Your balance is too low')).toBeVisible();
  await capture(phone, 'plan-low-balance');
  const planId = new URL(phone.url()).pathname.split('/').at(-1)!;

  // Money is added only after a payment succeeds.
  await phone.getByRole('link', { name: 'Add money' }).click();
  await phone.getByLabel('Amount to add in rupees').fill('50');
  await phone.getByRole('button', { name: 'Add money' }).click();
  await expect(phone.getByRole('alert')).toContainText('Add between ₹100 and ₹5,000');
  await phone.getByLabel('Amount to add in rupees').fill('500');
  await phone.getByRole('button', { name: 'Add money' }).click();
  await phone.getByRole('button', { name: 'Fail the payment' }).click();
  await expect(phone.getByRole('alert')).toContainText('The payment did not go through');
  await phone.getByRole('button', { name: 'Add money' }).click();
  await phone.getByRole('button', { name: 'Pay successfully' }).click();
  await expect(phone.getByText('₹500 was added to your balance.')).toBeVisible();
  await expect(phone.getByText('+₹500')).toBeVisible();

  // One date is changed, another is skipped, and a pause is set and removed.
  await phone.goto(`/plans/${planId}`);
  await expect(phone.getByRole('button', { name: 'Change plan' })).toBeVisible();
  await expect(phone.getByText('Your balance is too low')).toHaveCount(0);
  await phone.getByRole('button', { name: `Change ${label(3)}` }).click();
  await phone.getByRole('button', { name: 'Skip this day' }).click();
  await expect(phone.getByText('Skipped')).toBeVisible();
  await phone.getByRole('button', { name: `Change ${label(4)}` }).click();
  await phone.getByLabel('Packs on this day').fill('3');
  await phone.getByRole('button', { name: 'Save' }).click();
  await expect(phone.getByText(`${label(4)}, 3 packs`)).toBeVisible();
  await phone.getByRole('button', { name: 'Pause', exact: true }).click();
  await phone.getByLabel('First day without a delivery').fill(day(5));
  await phone.getByLabel('Start again on').fill(day(10));
  await capture(phone, 'pause');
  await phone.getByRole('button', { name: 'Pause', exact: true }).last().click();
  await expect(phone.getByText(`No deliveries from ${label(5)}.`)).toBeVisible();
  await expect(phone.getByText(`${label(5)}, 2 packs`)).toHaveCount(0);
  await capture(phone, 'plan-paused');
  await phone.getByRole('button', { name: 'Remove pause' }).click();
  await expect(phone.getByText(`${label(5)}, 2 packs`)).toBeVisible();
  await expect(phone.getByText(`${label(4)}, 3 packs`)).toBeVisible();

  // When the delivery closes, it becomes a paid order without anyone's help.
  await closeDelivery(planId, day(2));
  await expect(async () => {
    await phone.reload();
    await expect(phone.getByRole('link', { name: /^Order FF-/ })).toBeVisible({ timeout: 3000 });
  }).toPass({ timeout: 90_000 });
  await capture(phone, 'plan');
  await phone.getByRole('link', { name: /^Order FF-/ }).click();
  await expect(phone.getByText('₹71 was taken from your balance.')).toBeVisible();
  const number = (await phone.getByRole('heading', { level: 1 }).textContent())!.slice(6);
  await phone.goto('/balance');
  await expect(phone.getByText('₹429', { exact: true })).toBeVisible();
  await expect(phone.getByText('-₹71')).toBeVisible();

  // Staff set the milk figure, see the demand and confirm the supply.
  await page.getByRole('link', { name: 'Products', exact: true }).click();
  await page.getByRole('link', { name }).click();
  await page.getByRole('button', { name: 'Change milk' }).click();
  await page.getByLabel('Millilitres of milk for 1 litre').fill('1000');
  await page.getByRole('button', { name: 'Save milk' }).click();
  await expect(page.getByText('1 litre of milk for 1 litre')).toBeVisible();
  await page.goto(`/demand?date=${day(2)}`);
  const slot = page.getByRole('region').filter({ hasText: name }).first();
  await expect(slot.getByText('Orders are closed.')).toBeVisible();
  await expect(slot.getByText('Milk needed: 1.05 litres')).toBeVisible();
  await slot.getByRole('button', { name: 'Confirm supply' }).click();
  const dialog = page.getByRole('dialog', { name: 'Confirm supply' });
  await dialog.getByLabel(`${name}: more or less milk in litres`).fill('0.5');
  await dialog.getByRole('button', { name: 'Confirm supply' }).click();
  await expect(dialog.getByRole('alert')).toContainText('Give a short reason.');
  await dialog.getByLabel(`${name}: reason`).fill('Extra for tasting');
  await capture(page, 'confirm-supply');
  await dialog.getByRole('button', { name: 'Confirm supply' }).click();
  await expect(slot.getByText('Confirmed supply: 1.55 litres')).toBeVisible();
  await capture(page, 'demand');

  await page.goto('/orders');
  await page.getByLabel('Order number or customer').fill(number);
  await page.getByRole('button', { name: 'Find' }).click();
  await page.getByRole('link', { name: number }).click();
  await expect(page.getByText("From the customer's balance")).toBeVisible();

  // The customer stops the plan and gets the rest of the money back.
  await phone.goto(`/plans/${planId}`);
  await phone.getByRole('button', { name: 'Cancel plan' }).click();
  await phone.getByRole('button', { name: 'Yes, cancel it' }).click();
  await expect(phone.getByText('A delivery that had already closed still arrives.')).toBeVisible();
  await phone.goto('/balance');
  await phone.getByRole('button', { name: 'Ask for money back' }).click();
  await expect(phone.getByLabel('Amount in rupees')).toHaveValue('429');
  await phone.getByRole('button', { name: 'Send request' }).click();
  await expect(phone.getByText('We are checking your request for ₹429.')).toBeVisible();
  await capture(phone, 'balance');

  await page.getByRole('link', { name: 'their plan' }).click();
  await expect(page.getByText('Cancelled', { exact: true })).toBeVisible();
  await expect(page.getByRole('search')).toHaveCount(0);
  await capture(page, 'admin-plan');
  await page.getByRole('link', { name: 'Asha Rao' }).click();
  await expect(page.getByText('₹429 return waiting for a decision')).toBeVisible();
  await capture(page, 'admin-customer');
  const customerId = new URL(page.url()).pathname.split('/').at(-1)!;
  await page.goto('/balance-returns');
  const request = page
    .getByRole('listitem')
    .filter({ has: page.locator(`a[href="/customers/${customerId}"]`) });
  await capture(page, 'balance-returns');
  await request.getByRole('button', { name: 'Approve' }).click();
  await page.getByRole('button', { name: 'Return the money' }).click();
  await expect(request).toHaveCount(0);
  await readEmail(email, 'Your bank may take a few days');
  await expect(async () => {
    await phone.reload();
    await expect(phone.getByText('We returned ₹429.')).toBeVisible({ timeout: 3000 });
  }).toPass({ timeout: 60_000 });
  await expect(phone.getByText('₹0', { exact: true })).toBeVisible();

  await page.getByRole('link', { name: 'Plans', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Plan and balance settings' })).toBeVisible();
  await capture(page, 'admin-plans');
  await page.getByRole('link', { name: 'Audit log' }).click();
  await expect(page.getByText('Approved returning balance money to').first()).toBeVisible();
  await capture(page, 'audit');
});
