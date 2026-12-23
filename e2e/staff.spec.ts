import { execFileSync } from 'node:child_process';
import type { Page } from '@playwright/test';
import { TOTP } from 'otpauth';
import pg from 'pg';
import { apiEnv, databaseUrl } from './environment.js';
import { expect, readEmail, test, uniqueEmail } from './support.js';

const password = 'correct horse battery';

test.beforeEach(() => {
  test.skip(test.info().project.name !== 'admin', 'Admin app only');
});

/** Uses the server command, as on a new installation where nobody can sign in yet. */
async function inviteFirstOwner(email: string) {
  const client = new pg.Client({ connectionString: databaseUrl });
  await client.connect();
  await client.query('UPDATE staff SET active = false');
  await client.end();
  execFileSync('node', ['apps/api/dist/cli.js', 'invite-owner', email], {
    env: { ...process.env, ...apiEnv },
  });
}

async function joinFromEmail(page: Page, email: string, name: string) {
  const link = /http\S+#token=\S+/.exec(await readEmail(email))![0];
  await page.goto(link);
  await page.getByLabel('Your name').fill(name);
  expect(page.url()).not.toContain('token');
  await page.getByLabel('Password').fill('short');
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page.getByText('Use at least 12 characters.')).toBeVisible();
  await page.getByLabel('Password').fill(password);
  await page.getByRole('button', { name: 'Create account' }).click();

  await enterPassword(page, email);
  await expect(page).toHaveURL(/setup-2fa/);
  await page.getByLabel('Password').fill(password);
  await page.getByRole('button', { name: 'Continue' }).click();
  const totp = new TOTP({ secret: (await page.locator('code').textContent())!.trim() });
  await page.getByLabel('Code shown in the app').fill(totp.generate());
  await page.getByRole('button', { name: 'Turn on' }).click();
  await expect(page.getByRole('listitem')).toHaveCount(10);
  await page.getByRole('button', { name: 'I have saved them' }).click();
  await expect(page.getByRole('heading', { name: `Hello, ${name}` })).toBeVisible();
  return totp;
}

async function enterPassword(page: Page, email: string) {
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password').fill(password);
  await page.getByRole('button', { name: 'Sign in' }).click();
}

test('owner joins, invites staff, and deactivates them', async ({ page, browser }) => {
  test.setTimeout(60_000);
  const ownerEmail = uniqueEmail('owner');
  const supportEmail = uniqueEmail('support');
  await inviteFirstOwner(ownerEmail);
  const ownerTotp = await joinFromEmail(page, ownerEmail, 'Meera');

  await page.getByRole('link', { name: 'Staff', exact: true }).click();
  await page.getByRole('button', { name: 'Invite staff' }).click();
  await page.getByLabel('Email').fill(supportEmail);
  await page.getByLabel('Role', { exact: true }).selectOption({ label: 'Support' });
  await page.getByRole('button', { name: 'Send invitation' }).click();
  await expect(page.getByText(`Invitation sent to ${supportEmail}.`)).toBeVisible();

  const supportContext = await browser.newContext({
    baseURL: test.info().project.use.baseURL,
    extraHTTPHeaders: { 'x-forwarded-for': '10.9.8.7' },
  });
  const supportPage = await supportContext.newPage();
  await joinFromEmail(supportPage, supportEmail, 'Ravi');
  await expect(supportPage.getByRole('link', { name: 'Staff', exact: true })).toHaveCount(0);
  await supportPage.goto('/staff');
  await expect(supportPage.getByText('Your role does not allow this page.')).toBeVisible();

  await page.reload();
  await page.getByRole('button', { name: 'Deactivate Ravi' }).click();
  await page.getByLabel('Reason').fill('Left the team');
  await page.getByRole('button', { name: 'Deactivate', exact: true }).click();
  await expect(page.getByRole('row', { name: supportEmail })).toContainText('Deactivated');
  await supportPage.goto('/');
  await expect(supportPage).toHaveURL(/\/login/);
  await supportContext.close();

  await page.getByRole('button', { name: 'Deactivate Meera' }).click();
  await page.getByLabel('Reason').fill('Trying to leave');
  await page.getByRole('button', { name: 'Deactivate', exact: true }).click();
  await expect(page.getByRole('alert')).toContainText('always be one active Owner/Admin');
  await page.getByRole('button', { name: 'Cancel', exact: true }).last().click();

  await page.getByRole('link', { name: 'Audit log' }).click();
  await expect(page.getByRole('listitem').first()).toContainText('Left the team');

  await page.getByRole('button', { name: 'Sign out' }).click();
  await enterPassword(page, ownerEmail);
  await page.getByLabel('Code from your authenticator app').fill(ownerTotp.generate());
  await page.getByRole('button', { name: 'Continue' }).click();
  await expect(page.getByRole('heading', { name: 'Hello, Meera' })).toBeVisible();
});
