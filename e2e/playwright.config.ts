import { defineConfig, devices } from '@playwright/test';

// Optional root .env (gitignored). Real env vars win.
try {
  process.loadEnvFile(new URL('../.env', import.meta.url));
} catch {}

// The e2e servers listen on their own host, not DEV_HOST: IPv6 loopback by default. Before
// starting a server, Playwright connects to its port to check it's free. Under WSL with
// networkingMode=mirrored, a closed 127.0.0.1 port that hasn't been used for a while doesn't
// refuse, it hangs until the connect times out (~140 s per server); ::1 refuses at once.
// E2E_HOST=127.0.0.1 for a machine without IPv6.
const HOST = process.env.E2E_HOST ?? '::1';
const URL_HOST = HOST.includes(':') ? `[${HOST}]` : HOST;
const CI = Boolean(process.env.CI);

/*
 * e2e tests run on their own stack, never on the dev servers: Playwright starts an API and a
 * web server on their own ports, with their own database (`<name>_e2e`) and the keyword
 * classifier forced. So `pnpm dev` can keep running (on Claude or OpenAI, with your data)
 * while the tests replace all data and never reach a paid model.
 */
const API_PORT = Number(process.env.E2E_API_PORT ?? 3101);
const WEB_PORT = Number(process.env.E2E_WEB_PORT ?? 5174);

function e2eDatabaseUrl(): string {
  if (process.env.E2E_DATABASE_URL) return process.env.E2E_DATABASE_URL;
  if (!process.env.DATABASE_URL) throw new Error('Set DATABASE_URL (see .env.example): the e2e database is <name>_e2e.');
  const url = new URL(process.env.DATABASE_URL);
  url.pathname = `${url.pathname}_e2e`;
  return url.href;
}

/** What the e2e API runs with, over the root .env: the dev settings never leak in. */
const E2E_API_ENV = {
  DEV_HOST: HOST,
  API_PORT: String(API_PORT),
  DATABASE_URL: e2eDatabaseUrl(),
  CLASSIFIER: 'keywords',
  ANTHROPIC_API_KEY: '',
  OPENAI_API_KEY: '',
};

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
  // setup loads the 200-row fixture → read-only tests run in parallel → cleanup (supplier merges,
  // own fixture, one at a time) → classify (category suggestions, one at a time) → import tests change the data. A failure skips the later projects.
  projects: [
    { name: 'setup', testMatch: /data\.setup\.ts/ },
    {
      name: 'read',
      testMatch: /(home|spend|overview|savings)\.spec\.ts/,
      dependencies: ['setup'],
      use: { ...devices['Desktop Chrome'] },
    },
    {
      name: 'cleanup',
      testMatch: /suppliers\.spec\.ts/,
      dependencies: ['read'],
      // The tests share one database and change it: one worker, even with --repeat-each.
      workers: 1,
      use: { ...devices['Desktop Chrome'] },
    },
    {
      name: 'classify',
      testMatch: /categorize\.spec\.ts/,
      dependencies: ['cleanup'],
      // Accepting a suggestion changes categories: one worker, each test re-imports its data.
      workers: 1,
      use: { ...devices['Desktop Chrome'] },
    },
    {
      name: 'import',
      testMatch: /import\.spec\.ts/,
      dependencies: ['classify'],
      use: { ...devices['Desktop Chrome'] },
    },
  ],
  // Always started fresh (never reused), so a server left on these ports can't bring in other settings.
  webServer: [
    {
      // Creates and migrates the e2e database (refused unless its name ends in _e2e), then starts the API.
      command: 'pnpm --filter @spend-lens/api start:e2e',
      url: `http://${URL_HOST}:${API_PORT}/health`,
      env: E2E_API_ENV,
      reuseExistingServer: false,
      cwd: '..',
    },
    {
      command: 'pnpm --filter @spend-lens/web dev',
      url: `http://${URL_HOST}:${WEB_PORT}`,
      env: { DEV_HOST: HOST, API_PORT: String(API_PORT), WEB_PORT: String(WEB_PORT) },
      reuseExistingServer: false,
      cwd: '..',
    },
  ],
});
