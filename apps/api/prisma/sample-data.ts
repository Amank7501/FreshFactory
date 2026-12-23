import { randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import pg from 'pg';

// Clearly marked example data for trying the apps locally. Never for a real server.
if (existsSync('.env')) process.loadEnvFile('.env');
if (process.env.NODE_ENV === 'production') throw new Error('Sample data is for local use only.');

const client = new pg.Client({ connectionString: process.env.DATABASE_URL });
await client.connect();
try {
  await client.query('BEGIN');
  const existing = await client.query(
    `SELECT 1 FROM product UNION ALL SELECT 1 FROM delivery_zone UNION ALL SELECT 1 FROM category LIMIT 1`,
  );
  if (existing.rowCount) {
    console.log('Products or delivery areas already exist, so nothing was added.');
  } else {
    const [category, product, half, litre, zone] = Array.from({ length: 5 }, () => randomUUID());
    await client.query(`INSERT INTO category (id, name) VALUES ($1, 'Milk')`, [category]);
    await client.query(
      `INSERT INTO product (id, category_id, name, slug, description, ingredients, storage,
         shelf_life, unit, status, daily_limit, updated_at)
       VALUES ($1, $2, 'Sample milk', 'sample-milk', 'Example product for testing. Not for sale.',
         'Milk', 'Keep refrigerated.', 'Example only', 'ML', 'PUBLISHED', 100000, now())`,
      [product, category],
    );
    await client.query(
      `INSERT INTO product_variant (id, product_id, size, sku)
       VALUES ($1, $3, 500, 'SAMPLE-MILK-500'), ($2, $3, 1000, 'SAMPLE-MILK-1000')`,
      [half, litre, product],
    );
    await client.query(
      `INSERT INTO variant_price (id, variant_id, price_paise, starts_at)
       VALUES ($1, $2, 3500, now()), ($3, $4, 6800, now())`,
      [randomUUID(), half, randomUUID(), litre],
    );
    await client.query(`INSERT INTO delivery_zone (id, name) VALUES ($1, 'Sample area')`, [zone]);
    await client.query(`INSERT INTO zone_pincode (pincode, zone_id) VALUES ('560100', $1)`, [zone]);
    await client.query(
      `INSERT INTO delivery_slot (id, zone_id, name, start_minute, end_minute, weekdays, capacity,
         cutoff_days_before, cutoff_minute, active)
       VALUES ($1, $3, 'Morning', 360, 480, '{0,1,2,3,4,5,6}', 50, 1, 1260, true),
              ($2, $3, 'Evening', 960, 1080, '{0,1,2,3,4,5,6}', 50, 1, 1260, false)`,
      [randomUUID(), randomUUID(), zone],
    );
    console.log('Added sample milk and a sample delivery area for pincode 560100.');
  }
  await client.query('COMMIT');
} catch (error) {
  await client.query('ROLLBACK');
  throw error;
} finally {
  await client.end();
}
