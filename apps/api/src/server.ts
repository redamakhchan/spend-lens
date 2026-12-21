import { buildApp } from './app';

// Optional root .env (gitignored). Real env vars win.
try {
  process.loadEnvFile(new URL('../../../.env', import.meta.url));
} catch {}

const port = Number(process.env.API_PORT ?? 3001);
const host = process.env.DEV_HOST ?? '127.0.0.1';

const app = buildApp({ logger: true });

try {
  await app.listen({ port, host });
} catch (err) {
  app.log.error(err);
  process.exit(1);
}
