import { defineConfig } from '@playwright/test';
import { adminUrl, apiEnv, apiPort, customerUrl } from './e2e/environment.js';

// Separate ports and database, so browser tests can run while `pnpm dev` is open.
const apiUrl = `http://localhost:${apiPort}`;
const web = (name: string, url: string) => ({
  command: `pnpm --filter @freshfactory/${name} preview`,
  url,
  env: { WEB_PORT: new URL(url).port, API_URL: apiUrl },
});

const phone = { width: 390, height: 844 };
const desktop = { width: 1280, height: 800 };

export default defineConfig({
  testDir: 'e2e',
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  // Two browsers at a time and generous waits keep results reliable on a busy computer.
  workers: 2,
  timeout: 60_000,
  expect: { timeout: 10_000 },
  use: { trace: 'retain-on-failure', actionTimeout: 15_000 },
  projects: [
    {
      name: 'customer',
      testMatch: ['customer.spec.ts', 'status.spec.ts'],
      use: { baseURL: customerUrl, viewport: phone },
    },
    {
      name: 'admin',
      testMatch: ['staff.spec.ts', 'status.spec.ts'],
      use: { baseURL: adminUrl, viewport: desktop },
    },
    {
      // Uses both apps. It waits for the staff test, which deactivates every other staff account.
      name: 'shop',
      testMatch: [
        'catalogue.spec.ts',
        'ordering.spec.ts',
        'fulfilment.spec.ts',
        'plans.spec.ts',
        'farmers.spec.ts',
        'batches.spec.ts',
        'stock.spec.ts',
      ],
      dependencies: ['admin'],
      use: { baseURL: adminUrl, viewport: desktop },
    },
  ],
  webServer: [
    {
      command: 'pnpm --filter @freshfactory/api db:migrate && node apps/api/dist/main.js',
      url: `${apiUrl}/api/v1/health/ready`,
      env: apiEnv,
    },
    web('customer-web', customerUrl),
    web('admin-web', adminUrl),
  ],
});
