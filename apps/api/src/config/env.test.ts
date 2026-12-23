import { describe, expect, it } from 'vitest';
import { parseEnv } from './env.js';

const valid = {
  NODE_ENV: 'test',
  DATABASE_URL: 'postgresql://u:p@localhost:5432/db',
  CUSTOMER_APP_URL: 'http://localhost:5180',
  ADMIN_APP_URL: 'http://localhost:5181',
  AUTH_SECRET: 'x'.repeat(32),
  SMTP_URL: 'smtp://localhost:1025',
  EMAIL_FROM: 'FreshFactory <no-reply@example.com>',
};

describe('parseEnv', () => {
  it('applies defaults and converts the port', () => {
    expect(parseEnv(valid)).toMatchObject({ PORT: 4010, LOG_LEVEL: 'info' });
    expect(parseEnv({ ...valid, PORT: '5000' }).PORT).toBe(5000);
  });

  it('names every missing setting', () => {
    expect(() => parseEnv({})).toThrow(/NODE_ENV[\s\S]*DATABASE_URL[\s\S]*AUTH_SECRET/);
  });

  it('does not reveal the rejected value', () => {
    try {
      parseEnv({ ...valid, DATABASE_URL: 'mysql://root:hunter2@localhost/db' });
      expect.unreachable();
    } catch (error) {
      expect(String(error)).toContain('DATABASE_URL');
      expect(String(error)).not.toContain('hunter2');
    }
  });

  it('needs both Google settings or neither', () => {
    expect(parseEnv({ ...valid, GOOGLE_CLIENT_ID: '' }).GOOGLE_CLIENT_ID).toBeUndefined();
    expect(() => parseEnv({ ...valid, GOOGLE_CLIENT_ID: 'id' })).toThrow('GOOGLE_CLIENT_SECRET');
  });

  it('refuses the sample secret and plain http in production', () => {
    const production = { ...valid, NODE_ENV: 'production' };
    expect(() =>
      parseEnv({ ...production, AUTH_SECRET: 'development-only-secret-change-me-on-servers' }),
    ).toThrow(/AUTH_SECRET[\s\S]*https/);
  });
});
