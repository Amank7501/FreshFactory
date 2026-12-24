import { randomUUID } from 'node:crypto';
import { invite, joinStaff } from './staff-login.js';
import { expect, test, uniqueEmail } from './support.js';

test('a farmer brings milk, and only the accepted part is paid', async ({ page }) => {
  const email = uniqueEmail('owner');
  await joinStaff(page, await invite(email), email, 'Olga Owner');
  const farmer = `Ravi ${randomUUID().slice(0, 8)}`;
  const nav = page.getByRole('navigation', { name: 'Main' });
  const dialog = page.getByRole('dialog');

  await nav.getByRole('link', { name: 'Collection' }).click();
  for (const [label, value] of [
    ['Highest temperature in °C', '8'],
    ['Lowest fat in %', '3.2'],
    ['Highest fat in %', '8'],
    ['Lowest SNF in %', '8.3'],
    ['Highest SNF in %', '9.5'],
  ] as const) {
    await page.getByLabel(label).fill(value);
  }
  await page.getByRole('button', { name: 'Save settings' }).click();
  await expect(page.getByText('Settings saved.')).toBeVisible();

  await nav.getByRole('link', { name: 'Farmers' }).click();
  await page.getByRole('link', { name: 'Add farmer' }).click();
  await page.getByLabel('Name', { exact: true }).fill(farmer);
  await page.getByLabel('Mobile number').fill('98765 01234');
  await page.getByRole('button', { name: 'Add farmer' }).click();
  await expect(page.getByText('Enter where the farm is.')).toBeVisible();
  await page.getByLabel('Farm location').fill('Hosahalli village');
  await page.getByRole('button', { name: 'Add farmer' }).click();
  await expect(page.getByRole('heading', { name: farmer })).toBeVisible();

  await page.getByRole('button', { name: 'Set a rate' }).click();
  await dialog.getByLabel('Price per litre in rupees').fill('40');
  await dialog.getByLabel('Standard fat in %').fill('4');
  await dialog.getByLabel('Standard SNF in %').fill('8.5');
  await dialog.getByLabel('Rupees for each 0.1 of fat').fill('0.50');
  await dialog.getByLabel('Rupees for each 0.1 of SNF').fill('0.30');
  await dialog.getByRole('button', { name: 'Save rate' }).click();
  await expect(page.getByText('₹40 a litre at 4% fat')).toBeVisible();

  await page.getByRole('button', { name: 'Enter details' }).click();
  await dialog.getByLabel('Name on the account').fill('Ravi Kumar');
  await dialog.getByLabel('Account number').fill('123456789012');
  await dialog.getByLabel('IFSC').fill('ABCD0123456');
  await dialog.getByRole('button', { name: 'Save details' }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByText('123456789012')).toBeHidden();
  await page.getByRole('button', { name: 'Show', exact: true }).click();
  await expect(page.getByText('123456789012')).toBeVisible();

  // Recording works on a phone.
  await page.setViewportSize({ width: 390, height: 844 });
  const record = async (temperature: string) => {
    await page.goto('/collections/new');
    await page.getByLabel('Farmer').selectOption({ label: farmer });
    await page.getByLabel('Litres').fill('10');
    await page.getByLabel('Temperature in °C').fill(temperature);
    await page.getByLabel('Fat in %').fill('4.2');
    await page.getByLabel('SNF in %').fill('8.4');
    await page.getByLabel('Place').fill('Village centre');
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
      390,
    );
    await page.getByRole('button', { name: 'Save milk' }).click();
    await expect(page.getByRole('heading', { name: `10 litres from ${farmer}` })).toBeVisible();
  };
  await record('12');
  await expect(page.getByText('The temperature is 12 °C. The limit is 8 °C.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Accept' })).toBeHidden();
  await page.getByRole('button', { name: 'Reject' }).click();
  await dialog.getByLabel('Reason').fill('Too warm');
  await dialog.getByRole('button', { name: 'Reject' }).click();
  await expect(page.getByText('Rejected by Olga Owner')).toBeVisible();
  await record('6');
  await page.getByRole('button', { name: 'Accept' }).click();
  await dialog.getByRole('button', { name: 'Accept' }).click();
  await expect(page.getByText('Accepted by Olga Owner')).toBeVisible();
  await page.setViewportSize({ width: 1280, height: 800 });

  await page.goto('/collections/summary');
  await expect(page.getByRole('row').filter({ hasText: farmer })).toContainText(
    '10 litres10 litres',
  );

  await nav.getByRole('link', { name: 'Settlements' }).click();
  await page.getByRole('button', { name: 'Prepare settlement' }).click();
  await dialog.getByLabel('Farmer').selectOption({ label: farmer });
  await dialog.getByRole('button', { name: 'Prepare' }).click();
  const milk = page.getByRole('region', { name: 'Accepted milk' });
  // One heading, one collection and the total.
  await expect(milk.getByRole('row')).toHaveCount(3);
  await expect(milk.getByRole('row').nth(1)).toContainText('₹40.70₹407');
  await page.getByRole('button', { name: 'Add correction' }).click();
  await dialog.getByLabel('Change').selectOption('Pay less');
  await dialog.getByLabel('Amount in rupees').fill('7');
  await dialog.getByLabel('Reason').fill('Can deposit');
  await dialog.getByRole('button', { name: 'Add correction' }).click();
  await expect(page.getByRole('paragraph').filter({ hasText: 'Total to pay' })).toContainText(
    '₹400',
  );
  await page.getByRole('button', { name: 'Approve' }).click();
  await dialog.getByRole('button', { name: 'Approve' }).click();
  await page.getByRole('button', { name: 'Mark as paid' }).click();
  await dialog.getByLabel('Payment reference').fill('UTR 1234');
  await dialog.getByRole('button', { name: 'Mark as paid' }).click();
  await expect(page.getByText('reference UTR 1234')).toBeVisible();

  await page.emulateMedia({ media: 'print' });
  await expect(page.getByText('FreshFactory milk statement')).toBeVisible();
  await expect(nav).toBeHidden();
  await page.emulateMedia({ media: null });

  await page.getByRole('link', { name: farmer }).click();
  await expect(page.getByText('Approved and not paid yet:')).toContainText('₹0');
  await nav.getByRole('link', { name: 'Audit log' }).click();
  await expect(page.getByText('Looked at the payment details of').first()).toBeVisible();
  await expect(page.getByText('123456789012')).toBeHidden();
});
