import { buildApp } from './app';
import { ClassifierConfigError, classifierFromEnv } from './classification/select';
import { createDb, requireDatabaseUrl, runMigrations } from './db/client';

// Optional root .env (gitignored). Real env vars win.
try {
  process.loadEnvFile(new URL('../../../.env', import.meta.url));
} catch {}

const port = Number(process.env.API_PORT ?? 3001);
const host = process.env.DEV_HOST ?? '127.0.0.1';

let classifier;
try {
  classifier = classifierFromEnv(process.env);
} catch (err) {
  if (!(err instanceof ClassifierConfigError)) throw err;
  console.error(`Can't start the API: ${err.message}`);
  process.exit(1);
}

const { db, close } = createDb(requireDatabaseUrl());
const app = buildApp({ db, classifier, logger: true });
app.log.info(`Category suggestions: ${classifier.info.kind}${classifier.info.model ? ` (${classifier.info.model})` : ''}`);
app.addHook('onClose', close);

try {
  await runMigrations(db);
  await app.listen({ port, host });
} catch (err) {
  app.log.error(err);
  await close();
  process.exit(1);
}
