import { execSync } from 'node:child_process';
import pg from 'pg';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { TEST_DATABASE_URL } from './test-database.js';

const client = new pg.Client({ connectionString: TEST_DATABASE_URL });
const seed = () =>
  execSync('node prisma/seed.ts', {
    env: { ...process.env, DATABASE_URL: TEST_DATABASE_URL },
    stdio: 'pipe',
  });

beforeAll(async () => {
  await client.connect();
  await client.query('TRUNCATE app_setting');
});
afterAll(() => client.end());

it('can run twice without duplicating or overwriting settings', async () => {
  seed();
  await client.query(`UPDATE app_setting SET value = '"USD"' WHERE key = 'currency'`);
  seed();
  const { rows } = await client.query('SELECT key, value FROM app_setting ORDER BY key');
  expect(rows).toEqual([
    { key: 'booking_window_days', value: 7 },
    { key: 'currency', value: 'USD' },
    { key: 'timezone', value: 'Asia/Kolkata' },
  ]);
});
