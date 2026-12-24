import { tmpdir } from 'node:os';
import { join } from 'node:path';

/** Settings for the API that browser tests start. It has its own database and ports. */
export const apiPort = 4110;
export const customerUrl = 'http://localhost:5190';
export const adminUrl = 'http://localhost:5191';

export const databaseUrl =
  process.env.E2E_DATABASE_URL ??
  'postgresql://freshfactory:freshfactory@localhost:5433/freshfactory_e2e';

export const apiEnv = {
  NODE_ENV: 'test',
  PORT: String(apiPort),
  LOG_LEVEL: 'warn',
  DATABASE_URL: databaseUrl,
  CUSTOMER_APP_URL: customerUrl,
  ADMIN_APP_URL: adminUrl,
  AUTH_SECRET: 'browser-tests-only-secret-0123456789',
  DATA_SECRET: 'browser-tests-only-data-secret-012345',
  // Lets each test act as a different network address, so login limits do not mix.
  TRUST_PROXY_HOPS: '1',
  MEDIA_DIR: join(tmpdir(), 'freshfactory-e2e-media'),
  PAYMENT_PROVIDER: 'test',
  SMTP_URL: 'smtp://localhost:1025',
  EMAIL_FROM: 'FreshFactory <no-reply@freshfactory.localhost>',
};
