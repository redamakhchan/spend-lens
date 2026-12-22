import { ensureDatabase } from './ensure';

/*
 * Run by Playwright before it starts the API for e2e tests (`pnpm --filter @spend-lens/api
 * start:e2e`). The e2e tests replace all data, so this refuses any database not named *_e2e.
 */
const raw = process.env.DATABASE_URL;
if (!raw) throw new Error('DATABASE_URL is not set (Playwright sets it to the e2e database).');
const url = new URL(raw);
if (!url.pathname.endsWith('_e2e')) {
  throw new Error(`Refusing to start the e2e API on "${url.pathname.slice(1)}": the name must end in _e2e.`);
}
await ensureDatabase(url);
