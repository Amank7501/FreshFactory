import { existsSync } from 'node:fs';
import pg from 'pg';

if (existsSync('.env')) process.loadEnvFile('.env');

const settings = [
  { key: 'timezone', value: 'Asia/Kolkata', description: 'Business timezone for dates and slots' },
  { key: 'currency', value: 'INR', description: 'Currency code; amounts are stored in paise' },
  { key: 'booking_window_days', value: 7, description: 'How many days ahead customers can see' },
];

const client = new pg.Client({ connectionString: process.env.DATABASE_URL });
await client.connect();
try {
  for (const { key, value, description } of settings) {
    // Existing values are kept, so running the seed again never undoes an admin's change.
    await client.query(
      `INSERT INTO app_setting (key, value, description, updated_at)
       VALUES ($1, $2::jsonb, $3, now()) ON CONFLICT (key) DO NOTHING`,
      [key, JSON.stringify(value), description],
    );
  }
  console.log(`Seed complete: ${settings.length} settings checked.`);
} finally {
  await client.end();
}
