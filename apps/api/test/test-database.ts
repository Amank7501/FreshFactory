/** Always separate from development data. Copies are made from this one, one per test worker. */
export const TEMPLATE_DATABASE_URL =
  process.env.TEST_DATABASE_URL ??
  'postgresql://freshfactory:freshfactory@localhost:5433/freshfactory_test';

export function workerDatabaseUrl(worker: string | number): string {
  const url = new URL(TEMPLATE_DATABASE_URL);
  url.pathname += `_${worker}`;
  return url.toString();
}

export const TEST_DATABASE_URL = workerDatabaseUrl(process.env.VITEST_POOL_ID ?? 1);
