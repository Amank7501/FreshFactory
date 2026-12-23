import { execFileSync } from 'node:child_process';
import pg from 'pg';
import { apiEnv, databaseUrl } from './environment.js';
import { enterPassword, joinStaff } from './staff-login.js';
import { expect, readEmail, test, uniqueEmail } from './support.js';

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

const linkFromEmail = async (email: string) => /http\S+#token=\S+/.exec(await readEmail(email))![0];

test('owner joins, invites staff, and deactivates them', async ({ page, browser }) => {
  test.setTimeout(120_000);
  const ownerEmail = uniqueEmail('owner');
  const supportEmail = uniqueEmail('support');
  await inviteFirstOwner(ownerEmail);
  const ownerTotp = await joinStaff(page, await linkFromEmail(ownerEmail), ownerEmail, 'Meera');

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
  await joinStaff(supportPage, await linkFromEmail(supportEmail), supportEmail, 'Ravi');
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
