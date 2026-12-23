import { defineConfig } from '@playwright/test';
import { adminUrl, apiEnv, apiPort, customerUrl } from './e2e/environment.js';

// Separate ports and database, so browser tests can run while `pnpm dev` is open.
const apiUrl = `http://localhost:${apiPort}`;
const web = (name: string, url: string) => ({
  command: `pnpm --filter @freshfactory/${name} preview`,
  url,
  env: { WEB_PORT: new URL(url).port, API_URL: apiUrl },
});

export default defineConfig({
  testDir: 'e2e',
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  use: { trace: 'retain-on-failure' },
  projects: [
    { name: 'customer', use: { baseURL: customerUrl, viewport: { width: 390, height: 844 } } },
    { name: 'admin', use: { baseURL: adminUrl, viewport: { width: 1280, height: 800 } } },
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
