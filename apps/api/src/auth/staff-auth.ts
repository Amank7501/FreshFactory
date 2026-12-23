import { randomUUID } from 'node:crypto';
import { Logger } from '@nestjs/common';
import { betterAuth } from 'better-auth';
import { prismaAdapter } from 'better-auth/adapters/prisma';
import { APIError, createAuthMiddleware } from 'better-auth/api';
import { twoFactor } from 'better-auth/plugins';
import { allowAction } from '../common/action-limiter.js';
import type { Env } from '../config/env.js';
import type { PrismaService } from '../database/prisma.service.js';
import type { EmailSender } from '../email/email-sender.js';
import { passwordResetEmail } from '../email/templates.js';
import { CLIENT_IP_HEADER } from './client-ip.js';

/** Staff login: password plus an authenticator app. Accounts come only from invitations. */
export function createStaffAuth(env: Env, prisma: PrismaService, email: EmailSender) {
  const logger = new Logger('StaffAuth');

  return betterAuth({
    appName: 'FreshFactory Operations',
    baseURL: env.ADMIN_APP_URL,
    basePath: '/api/v1/auth/staff',
    secret: env.AUTH_SECRET,
    telemetry: { enabled: false },
    database: prismaAdapter(prisma, { provider: 'postgresql', transaction: true }),
    user: {
      modelName: 'staff',
      additionalFields: {
        role: { type: 'string', required: true, input: false },
        active: { type: 'boolean', required: true, input: false },
      },
    },
    session: {
      modelName: 'staffSession',
      expiresIn: env.STAFF_SESSION_HOURS * 3600,
      // A fixed length: activity does not extend a staff session.
      disableSessionRefresh: true,
    },
    account: { modelName: 'staffAccount', accountLinking: { enabled: false } },
    verification: { modelName: 'staffVerification' },
    emailAndPassword: {
      enabled: true,
      disableSignUp: true,
      minPasswordLength: 12,
      maxPasswordLength: 128,
      revokeSessionsOnPasswordReset: true,
      resetPasswordTokenExpiresIn: 3600,
      async sendResetPassword({ user, token }) {
        // Not awaited, so response time does not reveal whether the account exists.
        // The token sits after "#", which browsers never send to a server.
        const link = `${env.ADMIN_APP_URL}/reset-password#token=${encodeURIComponent(token)}`;
        email
          .send(passwordResetEmail(user.email, link))
          .catch(() => logger.error('A password reset email could not be sent'));
      },
    },
    rateLimit: { enabled: true, storage: 'database', modelName: 'rateLimit' },
    advanced: {
      cookiePrefix: 'ff-staff',
      // Stated outright because the library turns these checks off when tests run.
      disableOriginCheck: false,
      disableCSRFCheck: false,
      database: { generateId: () => randomUUID() },
      ipAddress: { ipAddressHeaders: [CLIENT_IP_HEADER] },
    },
    databaseHooks: {
      session: {
        create: {
          async before(session) {
            const staff = await prisma.staff.findUnique({ where: { id: session.userId } });
            if (!staff?.active) {
              throw new APIError('FORBIDDEN', {
                message: 'This account is not active. Contact your administrator.',
              });
            }
          },
        },
      },
    },
    hooks: {
      before: createAuthMiddleware(async (ctx) => {
        // "Remember this device" would let later sign-ins skip the second step.
        if (ctx.body?.trustDevice) throw new APIError('BAD_REQUEST');

        const limits: Record<string, { max: number; windowSeconds: number }> = {
          '/sign-in/email': { max: 20, windowSeconds: 900 },
          '/request-password-reset': { max: 5, windowSeconds: 3600 },
        };
        const limit = limits[ctx.path];
        if (!limit) return;
        const address = String(ctx.body?.email).trim().toLowerCase();
        if (!(await allowAction(prisma, ctx.path, address, limit))) {
          throw new APIError('TOO_MANY_REQUESTS');
        }
      }),
    },
    plugins: [
      twoFactor({
        issuer: 'FreshFactory Operations',
        schema: { twoFactor: { modelName: 'staffTwoFactor' } },
      }),
    ],
  });
}

export type StaffAuth = ReturnType<typeof createStaffAuth>;
export const STAFF_AUTH = Symbol('STAFF_AUTH');

/** Only these login routes are reachable. Turning 2FA off is deliberately missing. */
export const staffAuthRoutes = new Set([
  'POST /sign-in/email',
  'POST /sign-out',
  'POST /revoke-sessions',
  'POST /request-password-reset',
  'POST /reset-password',
  'POST /two-factor/enable',
  'POST /two-factor/verify-totp',
  'POST /two-factor/verify-backup-code',
]);
