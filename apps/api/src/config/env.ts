import { z } from 'zod';

const optionalText = z
  .string()
  .optional()
  .transform((value) => value || undefined);
const count = (fallback: number) => z.coerce.number().int().positive().default(fallback);

const envSchema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']),
    PORT: z.coerce.number().int().min(1).max(65535).default(4010),
    LOG_LEVEL: z
      .enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent'])
      .default('info'),
    DATABASE_URL: z.url({ protocol: /^postgres(ql)?$/, error: 'must be a PostgreSQL URL' }),
    CUSTOMER_APP_URL: z.url({ protocol: /^https?$/ }).transform((url) => new URL(url).origin),
    ADMIN_APP_URL: z.url({ protocol: /^https?$/ }).transform((url) => new URL(url).origin),
    AUTH_SECRET: z.string().min(32, 'must have at least 32 characters'),
    TRUST_PROXY_HOPS: z.coerce.number().int().min(0).max(5).default(0),
    SMTP_URL: z.url({ protocol: /^smtps?$/, error: 'must be an SMTP URL' }),
    EMAIL_FROM: z.string().min(3),
    MEDIA_DIR: z.string().min(1).default('media'),
    GOOGLE_CLIENT_ID: optionalText,
    GOOGLE_CLIENT_SECRET: optionalText,
    CUSTOMER_SESSION_DAYS: count(30),
    STAFF_SESSION_HOURS: count(12),
    EMAIL_CODE_MINUTES: count(5),
    EMAIL_CODE_ATTEMPTS: count(3),
    EMAIL_CODES_PER_HOUR: count(5),
    STAFF_INVITATION_HOURS: count(48),
  })
  .superRefine((env, ctx) => {
    if (!env.GOOGLE_CLIENT_ID !== !env.GOOGLE_CLIENT_SECRET) {
      ctx.addIssue({
        code: 'custom',
        path: ['GOOGLE_CLIENT_SECRET'],
        message: 'set both Google settings or neither',
      });
    }
    if (env.NODE_ENV !== 'production') return;
    if (env.AUTH_SECRET.startsWith('development-only')) {
      ctx.addIssue({ code: 'custom', path: ['AUTH_SECRET'], message: 'needs a real secret' });
    }
    for (const key of ['CUSTOMER_APP_URL', 'ADMIN_APP_URL'] as const) {
      if (!env[key].startsWith('https:')) {
        ctx.addIssue({ code: 'custom', path: [key], message: 'must use https in production' });
      }
    }
  });

export type Env = z.infer<typeof envSchema>;
export const ENV = Symbol('ENV');

/** Reports setting names and problems only; values may be secret. */
export function parseEnv(source: Record<string, string | undefined>): Env {
  const result = envSchema.safeParse(source);
  if (result.success) return result.data;

  const problems = result.error.issues.map((i) => `  - ${i.path.join('.')}: ${i.message}`);
  throw new Error(
    `Invalid environment settings:\n${problems.join('\n')}\nSee apps/api/.env.example.`,
  );
}
