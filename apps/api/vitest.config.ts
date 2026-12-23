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
          // Each worker has its own database copy, made in global-setup.ts.
          maxWorkers: 4,
          testTimeout: 30_000,
          // Each file starts the whole app, which is slow on a busy computer.
          hookTimeout: 40_000,
        },
      },
    ],
  },
});
