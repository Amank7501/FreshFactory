import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { startTestApp, uniqueEmail, type TestApp } from './support.js';

let t: TestApp;
beforeAll(async () => {
  t = await startTestApp({ GOOGLE_CLIENT_ID: 'test-id', GOOGLE_CLIENT_SECRET: 'test-secret' });
});
afterAll(() => t.app.close());

const signInPath = '/auth/customer/sign-in/email-otp';
const wrong = (code: string) => (code === '111111' ? '222222' : '111111');

describe('email code', () => {
  it('signs in, and the same email in capitals is the same account', async () => {
    const email = uniqueEmail();
    const first = await t.signInCustomer(email);
    const { id } = (await first.browser.get('/me')).body;

    const second = t.customerBrowser();
    const otp = await t.requestCode(second, email);
    await second.post(signInPath, { email: email.toUpperCase(), otp });
    expect((await second.get('/me')).body).toMatchObject({ id, email, termsAccepted: false });
  });

  it('uses a cookie that scripts cannot read', async () => {
    const browser = t.customerBrowser();
    const email = uniqueEmail();
    const otp = await t.requestCode(browser, email);
    const response = await browser.post(signInPath, { email, otp });
    const cookies = String(response.headers['set-cookie']);
    expect(cookies).toMatch(/ff-customer.*HttpOnly.*SameSite=Lax/i);
    expect(response.body).toEqual({});
  });

  it('stores the code only as a hash', async () => {
    const email = uniqueEmail();
    const otp = await t.requestCode(t.customerBrowser(), email);
    const rows = await t.prisma.customerVerification.findMany({
      where: { identifier: { contains: email } },
    });
    expect(rows).toHaveLength(1);
    expect(rows[0]?.value).not.toContain(otp);
  });

  it('says so when the email could not be sent', async () => {
    const response = await t
      .customerBrowser()
      .post('/auth/customer/email-otp/send-verification-otp', {
        email: uniqueEmail('undeliverable'),
        type: 'sign-in',
      });
    expect(response.status).toBe(503);
    expect(response.body.error.message).toContain('could not send the email');
  });

  it('works only once', async () => {
    const email = uniqueEmail();
    const otp = await t.requestCode(t.customerBrowser(), email);
    expect((await t.customerBrowser().post(signInPath, { email, otp })).status).toBe(200);
    expect((await t.customerBrowser().post(signInPath, { email, otp })).status).toBe(400);
  });

  it('stops working after three wrong attempts', async () => {
    const email = uniqueEmail();
    const browser = t.customerBrowser();
    const otp = await t.requestCode(browser, email);
    for (let i = 0; i < 3; i++) {
      const response = await t.customerBrowser().post(signInPath, { email, otp: wrong(otp) });
      expect(response.status).toBe(400);
      expect(response.body.error.message).toBe('That code is not correct.');
    }
    expect((await t.customerBrowser().post(signInPath, { email, otp })).status).not.toBe(200);
  });

  it('expires', async () => {
    const email = uniqueEmail();
    const otp = await t.requestCode(t.customerBrowser(), email);
    await t.prisma.customerVerification.updateMany({
      where: { identifier: { contains: email } },
      data: { expiresAt: new Date(Date.now() - 1000) },
    });
    const response = await t.customerBrowser().post(signInPath, { email, otp });
    expect(response.status).toBe(400);
  });

  it('limits codes per email, even from different networks', async () => {
    const email = uniqueEmail();
    for (let i = 0; i < 5; i++) await t.requestCode(t.customerBrowser(), email);
    const response = await t
      .customerBrowser()
      .post('/auth/customer/email-otp/send-verification-otp', { email, type: 'sign-in' });
    expect(response.status).toBe(429);
    expect(response.body.error.code).toBe('RATE_LIMITED');
  });

  it('limits requests from one network across many emails', async () => {
    const browser = t.customerBrowser();
    const statuses: number[] = [];
    for (let i = 0; i < 6; i++) {
      const response = await browser.post('/auth/customer/email-otp/send-verification-otp', {
        email: uniqueEmail(),
        type: 'sign-in',
      });
      statuses.push(response.status);
    }
    expect(statuses[0]).toBe(200);
    expect(statuses.at(-1)).toBe(429);
  });
});

describe('sessions', () => {
  it('sign-out ends the session on the server, not only in the browser', async () => {
    const { browser } = await t.signInCustomer();
    const copy = t.customerBrowser();
    copy.copyCookiesFrom(browser);
    await browser.post('/auth/customer/sign-out');
    expect((await copy.get('/me')).status).toBe(401);
  });

  it('can sign out of every device', async () => {
    const { browser: phone, email } = await t.signInCustomer();
    const { browser: laptop } = await t.signInCustomer(email);
    await phone.post('/auth/customer/revoke-sessions');
    expect((await laptop.get('/me')).status).toBe(401);
    expect((await phone.get('/me')).status).toBe(401);
  });
});

it.each([
  '/auth/customer/update-user',
  '/auth/customer/sign-up/email',
  '/auth/customer/delete-user',
  '/auth/customer/list-sessions',
])('keeps the unused library route %s closed', async (path) => {
  const { browser } = await t.signInCustomer();
  expect((await browser.post(path)).status).toBe(404);
});

describe('Google', () => {
  afterEach(() => vi.unstubAllGlobals());

  /** Runs the real redirect flow, with only Google's own servers replaced. */
  async function signInWithGoogle(profile: { email: string; email_verified: boolean }) {
    const browser = t.customerBrowser();
    const start = await browser.post('/auth/customer/sign-in/social', {
      provider: 'google',
      callbackURL: '/',
      errorCallbackURL: '/login',
    });
    const googleUrl = new URL(start.body.url);
    expect(googleUrl.hostname).toBe('accounts.google.com');

    const encode = (value: object) => Buffer.from(JSON.stringify(value)).toString('base64url');
    const now = Math.floor(Date.now() / 1000);
    const claims = {
      iss: 'https://accounts.google.com',
      aud: 'test-id',
      sub: `google-${profile.email}`,
      name: 'Asha Rao',
      iat: now,
      exp: now + 3600,
      nonce: googleUrl.searchParams.get('nonce') ?? undefined,
      ...profile,
    };
    vi.stubGlobal('fetch', async () =>
      Response.json({
        access_token: 'token',
        token_type: 'Bearer',
        expires_in: 3600,
        id_token: `${encode({ alg: 'RS256' })}.${encode(claims)}.signature`,
      }),
    );
    const state = encodeURIComponent(googleUrl.searchParams.get('state')!);
    const callback = await browser.get(`/auth/customer/callback/google?code=abc&state=${state}`);
    return { browser, callback };
  }

  it('joins the account already created by email code', async () => {
    const { browser: byCode, email } = await t.signInCustomer();
    const { browser: byGoogle } = await signInWithGoogle({ email, email_verified: true });
    const id = (await byCode.get('/me')).body.id;
    expect(id).toBeTruthy();
    expect((await byGoogle.get('/me')).body.id).toBe(id);
  });

  it('does not take over an account when Google has not verified the email', async () => {
    const { email } = await t.signInCustomer();
    const { browser, callback } = await signInWithGoogle({ email, email_verified: false });
    expect(callback.status).toBe(302);
    expect((await browser.get('/me')).status).toBe(401);
  });

  it('does not redirect to another website', async () => {
    const response = await t.customerBrowser().post('/auth/customer/sign-in/social', {
      provider: 'google',
      callbackURL: 'https://evil.example',
    });
    expect(response.status).toBe(403);
  });
});
