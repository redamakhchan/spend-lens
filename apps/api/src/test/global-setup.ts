import postgres from 'postgres';
import type { TestProject } from 'vitest/node';
import { createDb, runMigrations } from '../db/client';

/**
 * Tests run against a separate database next to the dev one (`<name>_test`), so
 * truncating tables never touches dev data. It is created if missing and migrated.
 */
export default async function setup(project: TestProject) {
  try {
    process.loadEnvFile(new URL('../../../../.env', import.meta.url));
  } catch {}

  const url = testDatabaseUrl();
  const name = decodeURIComponent(url.pathname.slice(1));

  const admin = postgres(url.href.replace(url.pathname, '/postgres'), { onnotice: () => {}, max: 1 });
  try {
    const [found] = await admin`select 1 from pg_database where datname = ${name}`;
    if (!found) await admin.unsafe(`create database "${name.replaceAll('"', '""')}"`);
  } catch (err) {
    throw new Error(`Cannot reach Postgres for the test database. Is it running (docker compose up -d)?`, {
      cause: err,
    });
  } finally {
    await admin.end();
  }

  const { db, close } = createDb(url.href);
  try {
    await runMigrations(db);
  } finally {
    await close();
  }

  project.provide('testDatabaseUrl', url.href);
}

function testDatabaseUrl(): URL {
  const raw = process.env.TEST_DATABASE_URL ?? process.env.DATABASE_URL;
  if (!raw) throw new Error('Set DATABASE_URL (or TEST_DATABASE_URL) to run the API tests. See .env.example.');
  const url = new URL(raw);
  if (!process.env.TEST_DATABASE_URL) url.pathname = `${url.pathname}_test`;
  if (!url.pathname.endsWith('_test')) {
    throw new Error(`Refusing to run tests against "${url.pathname.slice(1)}": the name must end in _test.`);
  }
  return url;
}

declare module 'vitest' {
  export interface ProvidedContext {
    testDatabaseUrl: string;
  }
}
