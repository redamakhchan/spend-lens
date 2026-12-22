import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    globalSetup: ['./src/test/global-setup.ts'],
    // Files share one test database and truncate it, so run them one at a time.
    fileParallelism: false,
  },
});
