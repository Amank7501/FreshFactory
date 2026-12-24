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

it('accepts no data secret, but not a weak one', () => {
  expect(parseEnv(valid).DATA_SECRET).toBeUndefined();
  expect(() => parseEnv({ ...valid, DATA_SECRET: 'short' })).toThrow('DATA_SECRET');
  const production = { ...valid, NODE_ENV: 'production' };
  expect(() =>
    parseEnv({ ...production, DATA_SECRET: 'development-only-data-secret-change-me' }),
  ).toThrow('DATA_SECRET');
});

describe('payment settings', () => {
  const problemsOf = (change: Record<string, string>) => {
    try {
      parseEnv({ ...valid, ...change });
      return '';
    } catch (error) {
      return (error as Error).message;
    }
  };
  const production = {
    NODE_ENV: 'production',
    CUSTOMER_APP_URL: 'https://shop.example',
    ADMIN_APP_URL: 'https://admin.example',
    AUTH_SECRET: 'a-real-secret-that-is-long-enough-123',
  };
  const keys = {
    PAYMENT_PROVIDER: 'razorpay',
    RAZORPAY_KEY_ID: 'rzp_live_x',
    RAZORPAY_KEY_SECRET: 'hidden-value',
  };

  it('are off by default and never pretend in production', () => {
    expect(parseEnv(valid).PAYMENT_PROVIDER).toBe('none');
    expect(problemsOf({ ...production, PAYMENT_PROVIDER: 'test' })).toContain('PAYMENT_PROVIDER');
  });

  it('refuse live keys locally and missing secrets in production', () => {
    const local = problemsOf(keys);
    expect(local).toContain('RAZORPAY_KEY_ID');
    expect(local).not.toContain('hidden-value');
    expect(problemsOf({ ...production, ...keys })).toContain('RAZORPAY_WEBHOOK_SECRET');
    expect(problemsOf({ ...production, ...keys, RAZORPAY_WEBHOOK_SECRET: 'x' })).toBe('');
  });
});
