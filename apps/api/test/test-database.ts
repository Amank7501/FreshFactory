/** Always a separate database, so tests never touch development data. */
export const TEST_DATABASE_URL =
  process.env.TEST_DATABASE_URL ??
  'postgresql://freshfactory:freshfactory@localhost:5433/freshfactory_test';
