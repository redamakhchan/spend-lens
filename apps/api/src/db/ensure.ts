import postgres from 'postgres';
import { createDb, runMigrations } from './client';

/**
 * Creates the database at `url` if it doesn't exist, then runs the migrations. Used for the
 * separate databases next to the dev one: `<name>_test` (Vitest) and `<name>_e2e` (Playwright).
 */
export async function ensureDatabase(url: URL): Promise<void> {
  const name = decodeURIComponent(url.pathname.slice(1));
  const admin = postgres(url.href.replace(url.pathname, '/postgres'), { onnotice: () => {}, max: 1 });
  try {
    const [found] = await admin`select 1 from pg_database where datname = ${name}`;
    if (!found) await admin.unsafe(`create database "${name.replaceAll('"', '""')}"`);
  } catch (err) {
    throw new Error(`Cannot reach Postgres to create "${name}". Is it running (docker compose up -d)?`, { cause: err });
  } finally {
    await admin.end();
  }

  const { db, close } = createDb(url.href);
  try {
    await runMigrations(db);
  } finally {
    await close();
  }
}
