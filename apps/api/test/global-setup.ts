import { execSync } from 'node:child_process';
import pg from 'pg';
import type { TestProject } from 'vitest/node';
import { TEMPLATE_DATABASE_URL, workerDatabaseUrl } from './test-database.js';

const nameOf = (url: string) => pg.escapeIdentifier(new URL(url).pathname.slice(1));

export default async function setup(project: TestProject): Promise<void> {
  // Creates the template database if needed, then applies every migration.
  execSync('pnpm exec prisma migrate deploy', {
    env: { ...process.env, DATABASE_URL: TEMPLATE_DATABASE_URL },
    stdio: 'pipe',
  });

  const maintenance = new URL(TEMPLATE_DATABASE_URL);
  maintenance.pathname = '/postgres';
  const client = new pg.Client({ connectionString: maintenance.toString() });
  await client.connect();
  try {
    for (let worker = 1; worker <= Number(project.config.maxWorkers); worker++) {
      const copy = nameOf(workerDatabaseUrl(worker));
      await client.query(`DROP DATABASE IF EXISTS ${copy} WITH (FORCE)`);
      await client.query(`CREATE DATABASE ${copy} TEMPLATE ${nameOf(TEMPLATE_DATABASE_URL)}`);
    }
  } finally {
    await client.end();
  }
}
