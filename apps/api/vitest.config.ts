import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    projects: [
      { test: { name: 'unit', include: ['src/**/*.test.ts'] } },
      {
        test: {
          name: 'integration',
          include: ['test/**/*.test.ts'],
          globalSetup: 'test/global-setup.ts',
          fileParallelism: false,
          testTimeout: 15_000,
        },
      },
    ],
  },
});
