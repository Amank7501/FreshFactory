import { createHash, randomUUID } from 'node:crypto';
import type { Page } from '@playwright/test';
import { TOTP } from 'otpauth';
import pg from 'pg';
import { adminUrl, databaseUrl } from './environment.js';
import { expect } from './support.js';

const password = 'correct horse battery';

/** Accepts an invitation, sets up two-factor sign-in and signs in. */
export async function joinStaff(page: Page, link: string, email: string, name: string) {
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

export async function enterPassword(page: Page, email: string) {
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password').fill(password);
  await page.getByRole('button', { name: 'Sign in' }).click();
}

/** Invites someone without touching other accounts, and returns the link. */
export async function invite(email: string, role = 'OWNER_ADMIN'): Promise<string> {
  const token = randomUUID();
  const client = new pg.Client({ connectionString: databaseUrl });
  await client.connect();
  await client.query(
    `INSERT INTO staff_invitation (id, email, role, token_hash, expires_at)
     VALUES ($1, $2, $3::staff_role, $4, now() + interval '1 hour')`,
    [randomUUID(), email, role, createHash('sha256').update(token).digest('hex')],
  );
  await client.end();
  return `${adminUrl}/accept-invitation#token=${token}`;
}
