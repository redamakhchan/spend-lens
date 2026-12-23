/*
 * Endpoint timings on generated data: `pnpm --filter @spend-lens/api bench [20000,500000]`.
 *
 * Runs on its own database, `<name>_bench` next to the dev one (the name is always derived from
 * DATABASE_URL plus _bench; created and migrated here), so dev and test data are never touched. For each size: an import
 * of that many seeded lines (seed 42), then every read endpoint through app.inject, median and
 * worst of 7 after a warm-up, then one categorize run and one accept. Keyword classifier only.
 * Not part of `pnpm test` or CI: it takes a minute or more and the numbers depend on the machine.
 */
import { PAGE_SIZE } from '@spend-lens/shared';
import { generateInvoiceLines } from '@spend-lens/seed';
import { buildApp } from './app';
import { createDb, requireDatabaseUrl } from './db/client';
import { ensureDatabase } from './db/ensure';
import { replaceImport } from './imports/store';

try {
  process.loadEnvFile(new URL('../../../.env', import.meta.url));
} catch {}

const url = new URL(requireDatabaseUrl());
url.pathname = `${url.pathname}_bench`;
await ensureDatabase(url);
const { db, close } = createDb(url.href);
const app = buildApp({ db });

const sizes = (process.argv[2] ?? '20000,500000').split(',').map(Number);
if (sizes.some((n) => !Number.isInteger(n) || n < 1)) throw new Error('Usage: bench [count,count,…], e.g. bench 20000,500000');

const ms = (n: number) => `${n.toFixed(1)} ms`.padStart(10);
const median = (xs: number[]) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)]!;

async function request(method: 'GET' | 'POST', path: string) {
  const started = performance.now();
  const res = await app.inject({ method, url: path });
  if (res.statusCode >= 400) throw new Error(`${method} ${path}: ${res.statusCode} ${res.body}`);
  return { ms: performance.now() - started, body: res.json() };
}

async function timed(label: string, path: string) {
  await request('GET', path);
  const times: number[] = [];
  for (let i = 0; i < 7; i++) times.push((await request('GET', path)).ms);
  console.log(`  ${label.padEnd(52)} median ${ms(median(times))}   worst ${ms(Math.max(...times))}`);
}

for (const count of sizes) {
  const started = performance.now();
  await replaceImport(db, { filename: 'bench.csv', lines: generateInvoiceLines({ seed: 42, count }), rejected: 0 });
  const importMs = performance.now() - started;
  await db.execute('analyze invoice_lines');
  const broad = (await request('GET', '/invoice-lines?supplier=a&sort=description&dir=asc')).body.total as number;

  console.log(`\n${count.toLocaleString('en-US')} lines: import ${(importMs / 1000).toFixed(1)} s`);
  await timed('spend: default (newest first), page 1', '/invoice-lines');
  await timed('spend: default, page 100', '/invoice-lines?page=100');
  await timed('spend: oldest first', '/invoice-lines?dir=asc&sort=date');
  await timed('spend: supplier "a", sort description, last page', `/invoice-lines?supplier=a&sort=description&dir=asc&page=${Math.ceil(broad / PAGE_SIZE)}`);
  await timed('spend: supplier "steelbridge"', '/invoice-lines?supplier=steelbridge');
  await timed('spend: uncategorized', '/invoice-lines?category=none');
  await timed('spend: one week', '/invoice-lines?from=2026-03-02&to=2026-03-08');
  await timed('spend: amount over 50,000', '/invoice-lines?min=50000');
  await timed('spend: sort amount desc', '/invoice-lines?sort=amount&dir=desc');
  await timed('overview', '/overview');
  await timed('supplier groups', '/supplier-groups');
  await timed('savings: tail', '/savings/tail');
  await timed('savings: price differences', '/savings/prices');
  await timed('categorize: list (before a run)', '/category-suggestions');

  const run = await request('POST', '/category-suggestions/run');
  console.log(`  ${'categorize: keyword run (once)'.padEnd(52)} ${''.padEnd(7)}${ms(run.ms)}   (${run.body.added} added)`);
  await timed('categorize: list (after the run)', '/category-suggestions');
  const first = (await request('GET', '/category-suggestions')).body.rows[0];
  const accept = await request('POST', `/category-suggestions/${first.id}/accept`);
  console.log(`  ${'categorize: accept (once)'.padEnd(52)} ${''.padEnd(7)}${ms(accept.ms)}   (${accept.body.lines} lines)`);
}

await app.close();
await close();
