import { expect, readEmail, test, uniqueEmail } from './support.js';

test.beforeEach(() => {
  test.skip(test.info().project.name !== 'customer', 'Customer app only');
});

test('customer signs in by email code and saves an address', async ({ page }) => {
  const email = uniqueEmail('asha');
  await page.goto('/addresses');
  await expect(page).toHaveURL(/\/login\?next=%2Faddresses/);

  await page.getByLabel('Email').fill('not-an-email');
  await page.getByRole('button', { name: 'Email me a code' }).click();
  await expect(page.getByLabel('Email')).toBeFocused();
  await expect(page.getByText('Enter a valid email address.')).toBeVisible();

  await page.getByLabel('Email').fill(email);
  await page.getByRole('button', { name: 'Email me a code' }).click();
  await page.getByLabel('Code').waitFor();
  const code = /\b\d{6}\b/.exec(await readEmail(email))![0];
  await page.getByLabel('Code').fill(code === '111111' ? '222222' : '111111');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('alert')).toHaveText('That code is not correct.');
  await page.getByLabel('Code').fill(code);
  await page.getByRole('button', { name: 'Sign in' }).click();

  await expect(page.getByRole('heading', { name: 'Your details' })).toBeVisible();
  await page.getByLabel('Name').fill('Asha Rao');
  await page.getByLabel('Mobile number').fill('98765 43210');
  await page.getByRole('button', { name: 'Continue' }).click();
  await expect(page.getByText('Accept the terms and privacy notice to continue.')).toBeVisible();
  await page.getByRole('checkbox').check();
  await page.getByRole('button', { name: 'Continue' }).click();

  await expect(page).toHaveURL(/\/addresses$/);
  await page.getByRole('button', { name: 'Add address' }).click();
  await expect(page.getByLabel('Recipient name')).toHaveValue('Asha Rao');
  await page.getByLabel('Flat, house or building').fill('Flat 4B, Lake View');
  await page.getByLabel('City').fill('Bengaluru');
  await page.getByLabel('Pincode').fill('560100');
  await page.getByRole('button', { name: 'Save address' }).click();
  await expect(page.getByText('Flat 4B, Lake View, Bengaluru 560100')).toBeVisible();
  await expect(page.getByText('Default', { exact: true })).toBeVisible();

  await page.reload();
  await page.getByRole('button', { name: /^Delete address for/ }).click();
  await page.getByRole('button', { name: 'Delete address', exact: true }).click();
  await expect(page.getByText('Add the place where you want your deliveries.')).toBeVisible();

  await page.getByRole('link', { name: 'Account' }).click();
  await page.getByRole('button', { name: 'Sign out', exact: true }).click();
  await expect(page.getByRole('link', { name: 'Sign in' }).first()).toBeVisible();
  await page.goto('/account');
  await expect(page).toHaveURL(/\/login/);
});

test('a return address cannot lead to another website', async ({ page }) => {
  const email = uniqueEmail('next');
  await page.goto('/login?next=//evil.example');
  await page.getByLabel('Email').fill(email);
  await page.getByRole('button', { name: 'Email me a code' }).click();
  await page.getByLabel('Code').fill(/\b\d{6}\b/.exec(await readEmail(email))![0]);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('heading', { name: 'Farm-sourced dairy' })).toBeVisible();
  expect(new URL(page.url()).hostname).toBe('localhost');
});
