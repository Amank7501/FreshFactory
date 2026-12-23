import { randomUUID } from 'node:crypto';
import { Logger } from '@nestjs/common';
import { betterAuth } from 'better-auth';
import { prismaAdapter } from 'better-auth/adapters/prisma';
import { APIError, createAuthMiddleware } from 'better-auth/api';
import { emailOTP } from 'better-auth/plugins';
import { allowAction } from '../common/action-limiter.js';
import type { Env } from '../config/env.js';
import type { PrismaService } from '../database/prisma.service.js';
import type { EmailSender } from '../email/email-sender.js';
import { loginCodeEmail } from '../email/templates.js';
import { CLIENT_IP_HEADER } from './client-ip.js';

/** Customer login: Google or an email code. Has its own tables and cookie, apart from staff. */
export function createCustomerAuth(env: Env, prisma: PrismaService, email: EmailSender) {
  const logger = new Logger('CustomerAuth');
  // The library hides email failures, so they are noted here and reported after the request.
  const failedRequests = new WeakSet<object>();

  return betterAuth({
    appName: 'FreshFactory',
    baseURL: env.CUSTOMER_APP_URL,
    basePath: '/api/v1/auth/customer',
    secret: env.AUTH_SECRET,
    telemetry: { enabled: false },
    database: prismaAdapter(prisma, { provider: 'postgresql', transaction: true }),
    user: {
      modelName: 'customer',
      additionalFields: { phone: { type: 'string', required: false, input: false } },
    },
    session: {
      modelName: 'customerSession',
      expiresIn: env.CUSTOMER_SESSION_DAYS * 86_400,
      updateAge: 86_400,
    },
    account: {
      modelName: 'customerAccount',
      // Google joins an existing account only when Google confirms the email is verified.
      accountLinking: { enabled: true, trustedProviders: [] },
    },
    verification: { modelName: 'customerVerification' },
    socialProviders:
      env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET
        ? {
            google: {
              clientId: env.GOOGLE_CLIENT_ID,
              clientSecret: env.GOOGLE_CLIENT_SECRET,
              prompt: 'select_account',
            },
          }
        : {},
    rateLimit: { enabled: true, storage: 'database', modelName: 'rateLimit' },
    advanced: {
      cookiePrefix: 'ff-customer',
      // Stated outright because the library turns these checks off when tests run.
      disableOriginCheck: false,
      disableCSRFCheck: false,
      database: { generateId: () => randomUUID() },
      ipAddress: { ipAddressHeaders: [CLIENT_IP_HEADER] },
    },
    hooks: {
      before: createAuthMiddleware(async (ctx) => {
        if (ctx.path !== '/email-otp/send-verification-otp') return;
        if (ctx.body?.type !== 'sign-in') throw new APIError('BAD_REQUEST');
        const address = String(ctx.body.email).trim().toLowerCase();
        const allowed = await allowAction(prisma, 'login-code', address, {
          max: env.EMAIL_CODES_PER_HOUR,
          windowSeconds: 3600,
        });
        if (!allowed) throw new APIError('TOO_MANY_REQUESTS');
      }),
      after: createAuthMiddleware(async (ctx) => {
        if (ctx.request && failedRequests.has(ctx.request)) {
          throw new APIError('SERVICE_UNAVAILABLE', { code: 'EMAIL_NOT_SENT' });
        }
      }),
    },
    plugins: [
      emailOTP({
        otpLength: 6,
        expiresIn: env.EMAIL_CODE_MINUTES * 60,
        allowedAttempts: env.EMAIL_CODE_ATTEMPTS,
        storeOTP: 'hashed',
        async sendVerificationOTP({ email: to, otp }, ctx) {
          try {
            await email.send(loginCodeEmail(to, otp, env.EMAIL_CODE_MINUTES));
          } catch {
            logger.error('A sign-in code email could not be sent');
            if (ctx?.request) failedRequests.add(ctx.request);
          }
        },
      }),
    ],
  });
}

export type CustomerAuth = ReturnType<typeof createCustomerAuth>;
export const CUSTOMER_AUTH = Symbol('CUSTOMER_AUTH');

/** Only these login routes are reachable. New library routes stay closed until listed. */
export const customerAuthRoutes = new Set([
  'POST /email-otp/send-verification-otp',
  'POST /sign-in/email-otp',
  'POST /sign-in/social',
  'GET /callback/google',
  'POST /sign-out',
  'POST /revoke-sessions',
]);
