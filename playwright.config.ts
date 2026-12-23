import { defineConfig } from '@playwright/test';

// Separate ports, so browser tests can run while `pnpm dev` is open.
const apiUrl = 'http://localhost:4110';
const web = (name: string, port: number) => ({
  command: `pnpm --filter @freshfactory/${name} preview`,
  url: `http://localhost:${port}`,
  env: { WEB_PORT: String(port), API_URL: apiUrl },
});

export default defineConfig({
  testDir: 'e2e',
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  use: { trace: 'retain-on-failure' },
  projects: [
    {
      name: 'customer',
      use: { baseURL: 'http://localhost:5190', viewport: { width: 390, height: 844 } },
    },
    {
      name: 'admin',
      use: { baseURL: 'http://localhost:5191', viewport: { width: 1280, height: 800 } },
    },
  ],
  webServer: [
    {
      command: 'node apps/api/dist/main.js',
      url: `${apiUrl}/api/v1/health/ready`,
      env: {
        NODE_ENV: 'test',
        PORT: '4110',
        LOG_LEVEL: 'warn',
        DATABASE_URL:
          process.env.TEST_DATABASE_URL ??
          'postgresql://freshfactory:freshfactory@localhost:5433/freshfactory_test',
      },
    },
    web('customer-web', 5190),
    web('admin-web', 5191),
  ],
});
