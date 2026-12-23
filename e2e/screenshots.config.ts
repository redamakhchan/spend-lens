import { defineConfig } from '@playwright/test';
import e2e from './playwright.config';

/*
 * README screenshots, not tests: `pnpm --filter @spend-lens/e2e screenshots`.
 * Same servers and e2e database as the tests (never the dev ones), on the seeded 20,000 lines
 * (`pnpm seed` writes data/invoice-lines.csv). Saves PNGs to assets/screenshots/.
 * Not part of `pnpm e2e` or CI.
 */
export default defineConfig({
  ...e2e,
  testDir: './screenshots',
  testMatch: /\.shots\.ts$/,
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: 'list',
  projects: [
    {
      name: 'screenshots',
      use: { viewport: { width: 1280, height: 800 }, deviceScaleFactor: 2, colorScheme: 'light' },
    },
  ],
});
