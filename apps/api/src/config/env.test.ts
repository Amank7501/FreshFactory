import { describe, expect, it } from 'vitest';
import { parseEnv } from './env.js';

const valid = { NODE_ENV: 'test', DATABASE_URL: 'postgresql://u:p@localhost:5432/db' };

describe('parseEnv', () => {
  it('applies defaults and converts the port', () => {
    expect(parseEnv(valid)).toMatchObject({ PORT: 4010, LOG_LEVEL: 'info' });
    expect(parseEnv({ ...valid, PORT: '5000' }).PORT).toBe(5000);
  });

  it('names every missing setting', () => {
    expect(() => parseEnv({})).toThrow(/NODE_ENV[\s\S]*DATABASE_URL/);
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
});
