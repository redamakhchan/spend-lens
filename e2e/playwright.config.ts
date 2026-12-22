import { defineConfig, devices } from '@playwright/test';

// Optional root .env (gitignored). Real env vars win.
try {
  process.loadEnvFile(new URL('../.env', import.meta.url));
} catch {}

// WSL with networkingMode=mirrored: a closed 127.0.0.1 port hangs instead of
// refusing, which stalls Playwright's server check. Set DEV_HOST=::1 there.
const HOST = process.env.DEV_HOST ?? '127.0.0.1';
const URL_HOST = HOST.includes(':') ? `[${HOST}]` : HOST;
const API_PORT = Number(process.env.API_PORT ?? 3001);
const WEB_PORT = Number(process.env.WEB_PORT ?? 5173);
const CI = Boolean(process.env.CI);

export default defineConfig({
  testDir: './tests',
  fullyParallel: true,
  forbidOnly: CI,
  retries: CI ? 2 : 0,
  reporter: CI ? [['list'], ['html', { open: 'never' }]] : 'list',
  use: {
    baseURL: `http://${URL_HOST}:${WEB_PORT}`,
    trace: 'on-first-retry',
  },
  // Imports replace all data, so the order matters:
  // setup loads the 200-row fixture → read-only tests run in parallel → import tests change the data.
  // A failure in `read` skips `import`.
  projects: [
    { name: 'setup', testMatch: /data\.setup\.ts/ },
    {
      name: 'read',
      testMatch: /(home|spend|overview)\.spec\.ts/,
      dependencies: ['setup'],
      use: { ...devices['Desktop Chrome'] },
    },
    {
      name: 'import',
      testMatch: /import\.spec\.ts/,
      dependencies: ['read'],
      use: { ...devices['Desktop Chrome'] },
    },
  ],
  webServer: [
    {
      command: 'pnpm --filter @spend-lens/api start',
      url: `http://${URL_HOST}:${API_PORT}/health`,
      reuseExistingServer: !CI,
      cwd: '..',
    },
    {
      command: 'pnpm --filter @spend-lens/web dev',
      url: `http://${URL_HOST}:${WEB_PORT}`,
      reuseExistingServer: !CI,
      cwd: '..',
    },
  ],
});
