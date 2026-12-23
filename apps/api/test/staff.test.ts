import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PASSWORD, startTestApp, uniqueEmail, type Browser, type TestApp } from './support.js';

let t: TestApp;
beforeAll(async () => {
  t = await startTestApp();
});
afterAll(() => t.app.close());

const signIn = (browser: Browser, email: string, password = PASSWORD) =>
  browser.post('/auth/staff/sign-in/email', { email, password });
const tokenIn = (text: string) => /#token=(\S+)/.exec(text)![1]!;
const reason = 'Test reason';

describe('two-step verification', () => {
  it('is required before anything but the own account', async () => {
    const { email } = await t.createStaff('OWNER_ADMIN');
    const browser = t.staffBrowser();
    await signIn(browser, email);
    expect((await browser.get('/staff/me')).body.twoFactorEnabled).toBe(false);
    expect((await browser.get('/staff')).status).toBe(403);
    await t.enrolTwoFactor(browser);
    expect((await browser.get('/staff')).status).toBe(200);
  });

  it('is asked for at every sign-in', async () => {
    const { email, totp } = await t.signInStaff('SUPPORT');
    const browser = t.staffBrowser();
    expect((await signIn(browser, email)).body.twoFactorRedirect).toBe(true);
    expect((await browser.get('/staff/me')).status).toBe(401);

    const path = '/auth/staff/two-factor/verify-totp';
    expect((await browser.post(path, { code: '000000' })).status).toBe(401);
    expect((await browser.post(path, { code: totp.generate(), trustDevice: true })).status).toBe(
      400,
    );
    expect((await browser.post(path, { code: totp.generate() })).status).toBe(200);
    expect((await browser.get('/staff/me')).status).toBe(200);
  });

  it('accepts each backup code once', async () => {
    const { email, backupCodes } = await t.signInStaff('SUPPORT');
    const attempt = async () => {
      const browser = t.staffBrowser();
      await signIn(browser, email);
      return browser.post('/auth/staff/two-factor/verify-backup-code', { code: backupCodes[0] });
    };
    expect((await attempt()).status).toBe(200);
    expect((await attempt()).status).toBe(401);
  });

  it('cannot be turned off, and there is no other way in', async () => {
    const { browser, email } = await t.signInStaff('SUPPORT');
    for (const path of [
      'two-factor/disable',
      'two-factor/send-otp',
      'sign-up/email',
      'update-user',
      'sign-in/social',
      'sign-in/email-otp',
    ]) {
      const response = await browser.post(`/auth/staff/${path}`, { email, password: PASSWORD });
      expect(response.status, path).toBe(404);
    }
  });
});

it('refuses a sign-out sent from another website', async () => {
  const { browser } = await t.signInStaff('SUPPORT');
  browser.origin = 'https://evil.example';
  expect((await browser.post('/auth/staff/sign-out')).status).toBe(403);
  expect((await browser.get('/staff/me')).status).toBe(200);
});

describe('invitations', () => {
  it('let one person join, once, with the chosen role', async () => {
    const { browser } = await t.signInStaff('OWNER_ADMIN');
    const email = uniqueEmail('new');
    const created = await browser.post('/staff-invitations', { email, role: 'QC_OPERATOR' });
    expect(created.status).toBe(201);
    const token = tokenIn(t.lastEmail(email).text);
    expect(created.text).not.toContain(token);
    expect(
      JSON.stringify(await t.prisma.staffInvitation.findMany({ where: { email } })),
    ).not.toContain(token);

    const guest = t.staffBrowser();
    expect((await guest.post('/staff-invitations/preview', { token })).body).toEqual({
      email,
      role: 'QC_OPERATOR',
    });
    const body = { token, name: 'Q', password: PASSWORD, role: 'OWNER_ADMIN' };
    const results = await Promise.all(
      [1, 2, 3].map(() => guest.post('/staff-invitations/accept', body)),
    );
    expect(results.map((r) => r.status).sort()).toEqual([204, 410, 410]);
    expect(await t.prisma.staff.findUnique({ where: { email } })).toMatchObject({
      role: 'QC_OPERATOR',
    });
    expect((await browser.post('/staff-invitations', { email, role: 'SUPPORT' })).status).toBe(409);
  });

  it('stop working when replaced, cancelled or expired', async () => {
    const { browser } = await t.signInStaff('OWNER_ADMIN');
    const email = uniqueEmail('new');
    const invite = async () => {
      const { body } = await browser.post('/staff-invitations', { email, role: 'SUPPORT' });
      return { id: body.id as string, token: tokenIn(t.lastEmail(email).text) };
    };
    const status = async (token: string) =>
      (await browser.post('/staff-invitations/preview', { token })).status;

    const first = await invite();
    const second = await invite();
    expect(await status(first.token)).toBe(410);
    expect(await status(second.token)).toBe(200);
    await browser.delete(`/staff-invitations/${second.id}`);
    expect(await status(second.token)).toBe(410);

    const third = await invite();
    await t.prisma.staffInvitation.update({
      where: { id: third.id },
      data: { expiresAt: new Date(0) },
    });
    expect(await status(third.token)).toBe(410);
  });
});

describe('managing staff', () => {
  it('deactivating locks a person out at once, and reactivating lets them back', async () => {
    const owner = await t.signInStaff('OWNER_ADMIN');
    const member = await t.signInStaff('SUPPORT');
    await owner.browser.patch(`/staff/${member.id}`, { active: false, reason });
    expect((await member.browser.get('/staff/me')).status).toBe(401);

    const browser = t.staffBrowser();
    await signIn(browser, member.email);
    await browser.post('/auth/staff/two-factor/verify-totp', { code: member.totp.generate() });
    expect((await browser.get('/staff/me')).status).toBe(401);
    expect(await t.prisma.staffSession.count({ where: { userId: member.id } })).toBe(0);

    await owner.browser.patch(`/staff/${member.id}`, { active: true, reason });
    const again = t.staffBrowser();
    await signIn(again, member.email);
    await again.post('/auth/staff/two-factor/verify-totp', { code: member.totp.generate() });
    expect((await again.get('/staff/me')).status).toBe(200);
  });

  it('a role change ends old sessions', async () => {
    const owner = await t.signInStaff('OWNER_ADMIN');
    const member = await t.signInStaff('SUPPORT');
    const response = await owner.browser.patch(`/staff/${member.id}`, {
      role: 'QC_OPERATOR',
      reason,
    });
    expect(response.body.role).toBe('QC_OPERATOR');
    expect((await member.browser.get('/staff/me')).status).toBe(401);
  });

  it('never removes the last owner, even when two leave at the same moment', async () => {
    await t.prisma.staff.updateMany({ where: { role: 'OWNER_ADMIN' }, data: { active: false } });
    const a = await t.signInStaff('OWNER_ADMIN');
    const b = await t.signInStaff('OWNER_ADMIN');
    const results = await Promise.all([
      a.browser.patch(`/staff/${a.id}`, { active: false, reason }),
      b.browser.patch(`/staff/${b.id}`, { role: 'SUPPORT', reason }),
    ]);
    expect(results.map((r) => r.status).sort()).toEqual([200, 409]);
    expect(await t.prisma.staff.count({ where: { role: 'OWNER_ADMIN', active: true } })).toBe(1);
  });

  it('resetting 2FA ends sessions, asks for a new setup and tells the person', async () => {
    const owner = await t.signInStaff('OWNER_ADMIN');
    const member = await t.signInStaff('SUPPORT');
    expect((await owner.browser.post(`/staff/${owner.id}/reset-2fa`, { reason })).status).toBe(409);
    await owner.browser.post(`/staff/${member.id}/reset-2fa`, { reason });
    expect((await member.browser.get('/staff/me')).status).toBe(401);
    expect(t.lastEmail(member.email).subject).toContain('reset');

    const browser = t.staffBrowser();
    await signIn(browser, member.email);
    expect((await browser.get('/staff/me')).body.twoFactorEnabled).toBe(false);
    await t.enrolTwoFactor(browser);
  });
});

describe('forgotten password', () => {
  it('works once, ends old sessions and still needs 2FA', async () => {
    const { browser: old, email } = await t.signInStaff('SUPPORT');
    const guest = t.staffBrowser();
    await guest.post('/auth/staff/request-password-reset', { email });
    const token = tokenIn(t.lastEmail(email).text);
    const reset = (newPassword: string) =>
      guest.post('/auth/staff/reset-password', { token: decodeURIComponent(token), newPassword });

    expect((await reset('short')).status).toBe(400);
    expect((await reset('a brand new password')).status).toBe(200);
    expect((await reset('another new password')).status).toBe(400);
    expect((await old.get('/staff/me')).status).toBe(401);
    expect((await signIn(guest, email)).status).toBe(401);
    expect((await signIn(guest, email, 'a brand new password')).body.twoFactorRedirect).toBe(true);
  });

  it('gives the same answer for an unknown email', async () => {
    const { email } = await t.createStaff('SUPPORT');
    const ask = (address: string) =>
      t.staffBrowser().post('/auth/staff/request-password-reset', { email: address });
    const [known, unknown] = [await ask(email), await ask(uniqueEmail())];
    expect(unknown.status).toBe(known.status);
    expect(unknown.body).toEqual(known.body);
  });
});

describe('audit log', () => {
  it('records who changed what and why', async () => {
    const owner = await t.signInStaff('OWNER_ADMIN');
    const member = await t.createStaff('SUPPORT');
    await owner.browser.patch(`/staff/${member.id}`, { role: 'QC_OPERATOR', reason });
    const { items } = (await owner.browser.get('/audit-events')).body;
    expect(items[0]).toMatchObject({
      actorName: 'OWNER_ADMIN',
      action: 'staff.updated',
      entityLabel: member.email,
      reason,
      before: { role: 'SUPPORT', active: true },
      after: { role: 'QC_OPERATOR', active: true },
    });
  });

  it('cannot be edited or erased', async () => {
    await t.createStaff('SUPPORT');
    const run = (sql: string) => t.prisma.$executeRawUnsafe(sql);
    await expect(run(`UPDATE audit_event SET reason = 'x'`)).rejects.toThrow('append-only');
    await expect(run('DELETE FROM audit_event')).rejects.toThrow('append-only');
    await expect(run('TRUNCATE audit_event')).rejects.toThrow('append-only');
  });
});
