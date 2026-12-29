import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['packages/*/tests/**/*.test.ts', 'site/src/**/*.test.ts', 'ops/tests/**/*.test.ts', 'admin/tests/**/*.test.ts'],
    environment: 'node',
    testTimeout: 30_000,
  },
});
