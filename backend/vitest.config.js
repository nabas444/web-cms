import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    globals: true,
    fileParallelism: false,
    hookTimeout: 30000,
    testTimeout: 30000,
    setupFiles: ['./tests/helpers/permissionTestHelper.js'],
    include: ['tests/**/*.test.js'],
  },
});
