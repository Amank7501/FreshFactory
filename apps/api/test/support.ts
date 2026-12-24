import { randomUUID } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { NestExpressApplication } from '@nestjs/platform-express';
import type { StaffRole } from '@freshfactory/contracts';
import { TOTP, URI } from 'otpauth';
import request, { type Response } from 'supertest';
import { Clock } from '../src/common/clock.js';
import { parseEnv } from '../src/config/env.js';
import { createApp } from '../src/create-app.js';
import { PrismaService } from '../src/database/prisma.service.js';
import type { Email } from '../src/email/email-sender.js';
import { InvitationsService } from '../src/staff/invitations.service.js';
import { TEST_DATABASE_URL } from './test-database.js';

export const CUSTOMER_APP = 'http://localhost:5180';
export const ADMIN_APP = 'http://localhost:5181';
export const PASSWORD = 'correct horse battery';

export const testEnv = {
  NODE_ENV: 'test',
  LOG_LEVEL: 'silent',
  DATABASE_URL: TEST_DATABASE_URL,
  CUSTOMER_APP_URL: CUSTOMER_APP,
  ADMIN_APP_URL: ADMIN_APP,
  MEDIA_DIR: join(tmpdir(), 'freshfactory-test-media'),
  AUTH_SECRET: 'test-only-secret-that-is-long-enough',
  DATA_SECRET: 'test-only-data-secret-that-is-long',
  SMTP_URL: 'smtp://localhost:1',
  EMAIL_FROM: 'test@example.com',
  TRUST_PROXY_HOPS: '1',
  PAYMENT_PROVIDER: 'test',
};

export const uniqueEmail = (prefix = 'user') => `${prefix}-${randomUUID()}@example.com`;

/** Behaves like one browser: keeps cookies and has its own network address. */
export class Browser {
  private cookies = new Map<string, string>();
  private readonly ip = Array.from({ length: 4 }, () => 1 + Math.floor(Math.random() * 250)).join(
    '.',
  );

  constructor(
    private readonly app: NestExpressApplication,
    public origin: string,
  ) {}

  async upload(path: string, file: Buffer, fields: Record<string, string>): Promise<Response> {
    return request(this.app.getHttpServer())
      .post(`/api/v1${path}`)
      .set('origin', this.origin)
      .set('cookie', this.cookieHeader())
      .field(fields)
      .attach('file', file, '../../evil.html');
  }

  async send(method: string, path: string, body?: object): Promise<Response> {
    const verb = method.toLowerCase() as 'get' | 'post' | 'patch' | 'put' | 'delete';
    const client = request(this.app.getHttpServer());
    const response = await client[verb](`/api/v1${path}`)
      .set('origin', this.origin)
      .set('x-forwarded-for', this.ip)
      .set('cookie', this.cookieHeader())
      .send(body);
    for (const line of (response.headers['set-cookie'] as unknown as string[]) ?? []) {
      const [pair = ''] = line.split(';');
      const at = pair.indexOf('=');
      const isRemoved = /max-age=0/i.test(line);
      if (isRemoved) this.cookies.delete(pair.slice(0, at));
      else this.cookies.set(pair.slice(0, at), pair.slice(at + 1));
    }
    return response;
  }

  get = (path: string) => this.send('GET', path);
  post = (path: string, body: object = {}) => this.send('POST', path, body);
  put = (path: string, body: object) => this.send('PUT', path, body);
  patch = (path: string, body: object) => this.send('PATCH', path, body);
  delete = (path: string) => this.send('DELETE', path);

  cookieHeader(): string {
    return [...this.cookies].map(([name, value]) => `${name}=${value}`).join('; ');
  }

  copyCookiesFrom(other: Browser): void {
    this.cookies = new Map(other.cookies);
  }
}

export async function startTestApp(env: Record<string, string> = {}) {
  const inbox: Email[] = [];
  const app = await createApp(parseEnv({ ...testEnv, ...env }), {
    async send(email) {
      if (email.to.startsWith('undeliverable')) throw new Error('Mail server is down');
      inbox.push(email);
    },
  });
  await app.init();
  const prisma = app.get(PrismaService);

  /** Moves the business clock. Login sessions keep using real time. */
  const setTime = (now: string | null) => {
    const clock = app.get(Clock);
    clock.now = () => (now ? new Date(now) : new Date());
  };

  const lastEmail = (to: string) => {
    const email = inbox.findLast((e) => e.to === to);
    if (!email) throw new Error(`No email for ${to}`);
    return email;
  };
  const customerBrowser = () => new Browser(app, CUSTOMER_APP);
  const staffBrowser = () => new Browser(app, ADMIN_APP);

  const requestCode = async (browser: Browser, email: string) => {
    const response = await browser.post('/auth/customer/email-otp/send-verification-otp', {
      email,
      type: 'sign-in',
    });
    if (response.status !== 200) throw new Error(`Code request failed: ${response.text}`);
    return /\b\d{6}\b/.exec(lastEmail(email).text)![0];
  };

  const signInCustomer = async (email = uniqueEmail('customer')) => {
    const browser = customerBrowser();
    const otp = await requestCode(browser, email);
    const response = await browser.post('/auth/customer/sign-in/email-otp', { email, otp });
    if (response.status !== 200) throw new Error(`Sign-in failed: ${response.text}`);
    return { browser, email };
  };

  /** A customer with a name, phone, accepted terms and one saved address. */
  const readyCustomer = async (pincode: string) => {
    const { browser, email } = await signInCustomer();
    await browser.patch('/me', { name: 'Asha Rao', phone: '9876543210' });
    const { body: config } = await browser.get('/config');
    await browser.post('/me/consents', { termsVersion: config.termsVersion });
    const { body: address } = await browser.post('/me/addresses', {
      recipientName: 'Asha Rao',
      phone: '9876543210',
      line1: '4B Lake View',
      city: 'Bengaluru',
      pincode,
    });
    return { browser, email, addressId: address.id as string };
  };

  /** Creates a staff member through a real invitation. */
  const createStaff = async (role: StaffRole, email = uniqueEmail('staff')) => {
    const invitations = app.get(InvitationsService);
    const { link } = await invitations.create({ id: null }, { email, role });
    await invitations.accept({ token: link.split('#token=')[1]!, name: role, password: PASSWORD });
    const { id } = await prisma.staff.findUniqueOrThrow({ where: { email } });
    return { id, email };
  };

  const enrolTwoFactor = async (browser: Browser) => {
    const enabled = await browser.post('/auth/staff/two-factor/enable', { password: PASSWORD });
    const totp = URI.parse(enabled.body.totpURI) as TOTP;
    const verified = await browser.post('/auth/staff/two-factor/verify-totp', {
      code: totp.generate(),
    });
    if (verified.status !== 200) throw new Error(`2FA setup failed: ${verified.text}`);
    return { totp, backupCodes: enabled.body.backupCodes as string[] };
  };

  const signInStaff = async (role: StaffRole) => {
    const staff = await createStaff(role);
    const browser = staffBrowser();
    await browser.post('/auth/staff/sign-in/email', { email: staff.email, password: PASSWORD });
    return { ...staff, browser, ...(await enrolTwoFactor(browser)) };
  };

  return {
    app,
    prisma,
    inbox,
    setTime,
    lastEmail,
    customerBrowser,
    staffBrowser,
    requestCode,
    signInCustomer,
    readyCustomer,
    createStaff,
    enrolTwoFactor,
    signInStaff,
  };
}

export type TestApp = Awaited<ReturnType<typeof startTestApp>>;
