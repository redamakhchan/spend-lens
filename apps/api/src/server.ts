import { buildApp } from './app';
import { createDb, requireDatabaseUrl, runMigrations } from './db/client';

// Optional root .env (gitignored). Real env vars win.
try {
  process.loadEnvFile(new URL('../../../.env', import.meta.url));
} catch {}

const port = Number(process.env.API_PORT ?? 3001);
const host = process.env.DEV_HOST ?? '127.0.0.1';

const { db, close } = createDb(requireDatabaseUrl());
const app = buildApp({ db, logger: true });
app.addHook('onClose', close);

try {
  await runMigrations(db);
  await app.listen({ port, host });
} catch (err) {
  app.log.error(err);
  await close();
  process.exit(1);
}
