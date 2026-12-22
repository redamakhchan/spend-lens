import { readFileSync } from 'node:fs';
import { ApiError, CSV_REQUIRED_COLUMNS, ImportResult, MAX_IMPORT_ERRORS } from '@spend-lens/shared';
import { generateInvoiceLines, toCsv } from '@spend-lens/seed';
import { asc } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildApp } from '../app';
import { imports, invoiceLines } from '../db/schema';
import { useTestDb } from '../test/db';
import { MAX_UPLOAD_BYTES } from './routes';

const db = useTestDb();
const app = buildApp({ db });
beforeAll(() => app.ready());
afterAll(() => app.close());

const HEADER = CSV_REQUIRED_COLUMNS.join(',');
const csv100 = toCsv(generateInvoiceLines({ seed: 42, count: 100 }));

/** A multipart/form-data body with one part, as a browser sends a file input. */
function multipart(parts: { name: string; filename?: string; type?: string; content: string | Buffer }[]) {
  const boundary = '----spendlens-test-boundary';
  const chunks = parts.flatMap(({ name, filename, type = 'text/csv', content }) => [
    Buffer.from(
      `--${boundary}\r\nContent-Disposition: form-data; name="${name}"` +
        (filename ? `; filename="${filename}"\r\nContent-Type: ${type}` : '') +
        '\r\n\r\n',
    ),
    Buffer.from(content),
    Buffer.from('\r\n'),
  ]);
  return {
    payload: Buffer.concat([...chunks, Buffer.from(`--${boundary}--\r\n`)]),
    headers: { 'content-type': `multipart/form-data; boundary=${boundary}` },
  };
}

const upload = (content: string | Buffer, filename = 'lines.csv') =>
  app.inject({ method: 'POST', url: '/imports', ...multipart([{ name: 'file', filename, content }]) });

async function importOk(content: string | Buffer, filename?: string) {
  const res = await upload(content, filename);
  expect(res.statusCode, res.body).toBe(200);
  return ImportResult.parse(res.json());
}

const storedLines = () => db.select().from(invoiceLines).orderBy(asc(invoiceLines.id));
const storedImports = () => db.select().from(imports);

describe('POST /imports', () => {
  it('imports a valid file and stores every line with exact values', async () => {
    const result = await importOk(csv100, 'invoice-lines-100.csv');

    expect(result).toEqual({ importId: expect.any(Number), imported: 100, rejected: 0, errors: [], errorsTruncated: false });
    const [stored] = await storedImports();
    expect(stored).toMatchObject({ id: result.importId, filename: 'invoice-lines-100.csv', imported: 100, rejected: 0 });

    const lines = await storedLines();
    expect(lines.map(({ id: _id, importId: _importId, ...line }) => line)).toEqual(generateInvoiceLines({ seed: 42, count: 100 }));
    expect(new Set(lines.map((l) => l.importId))).toEqual(new Set([result.importId]));
  });

  it('imports the valid rows of the e2e sample and lists the 2 bad ones with reasons', async () => {
    const fixture = readFileSync(new URL('../../../../e2e/fixtures/invoice-lines-100-2-bad.csv', import.meta.url));
    const result = await importOk(fixture);

    expect(result).toMatchObject({ imported: 98, rejected: 2, errorsTruncated: false });
    expect(result.errors).toEqual([
      { row: 5, column: 'date', message: 'Expected a valid date (YYYY-MM-DD)' },
      { row: 37, column: 'quantity', message: 'Expected a whole number greater than 0' },
    ]);
    expect(await storedLines()).toHaveLength(98);
  });

  it('replaces the previous import', async () => {
    const first = await importOk(csv100);
    const second = await importOk(`${HEADER}\n${csv100.split('\n')[1]}\n`);

    expect(second.importId).toBeGreaterThan(first.importId!);
    expect(await storedImports()).toEqual([expect.objectContaining({ id: second.importId, imported: 1 })]);
    expect(await storedLines()).toHaveLength(1);
  });

  it('keeps the existing data when no row is valid', async () => {
    const { importId } = await importOk(csv100);
    const allBad = csv100.replaceAll(',USD,', ',usd,');

    const result = await importOk(allBad);

    expect(result).toMatchObject({ importId: null, imported: 0, rejected: 100, errorsTruncated: false });
    expect(result.errors).toHaveLength(100);
    expect(await storedImports()).toEqual([expect.objectContaining({ id: importId })]);
    expect(await storedLines()).toHaveLength(100);
  });

  it('returns 0 and 0, and changes nothing, for a header-only file', async () => {
    await importOk(csv100);
    expect(await importOk(`${HEADER}\n`)).toEqual({
      importId: null,
      imported: 0,
      rejected: 0,
      errors: [],
      errorsTruncated: false,
    });
    expect(await storedLines()).toHaveLength(100);
  });

  it(`caps the error list at ${MAX_IMPORT_ERRORS}`, async () => {
    const bad = csv100.split('\n')[1]!.replace(',USD,', ',usd,');
    const result = await importOk(`${HEADER}\n${Array(250).fill(bad).join('\n')}\n`);
    expect(result).toMatchObject({ rejected: 250, errorsTruncated: true });
    expect(result.errors).toHaveLength(MAX_IMPORT_ERRORS);
  });

  it('accepts a BOM and columns in a different order', async () => {
    const [header, ...rows] = csv100.trimEnd().split('\n');
    const reorder = (line: string) => {
      const [first, ...rest] = line.split(/,(?=(?:[^"]*"[^"]*")*[^"]*$)/);
      return [...rest, first].join(',');
    };
    const result = await importOk(`\uFEFF${[header!, ...rows].map(reorder).join('\r\n')}\r\n`);
    expect(result).toMatchObject({ imported: 100, rejected: 0 });
  });

  describe('refuses the whole file with 400 and keeps the existing data', () => {
    it.each([
      ['a .txt file', () => upload('This is not a CSV file.\n', 'not-a-csv.txt'), /^Only CSV files are accepted/],
      ['an Excel file', () => upload(Buffer.from([0x50, 0x4b, 0x03, 0x04]), 'lines.xlsx'), /^Only CSV files are accepted/],
      ['an empty file', () => upload(''), /^The file is empty\.$/],
      ['a file missing columns', () => upload('date,amount\n2026-01-01,1.00\n'), /^Missing columns: supplier_name/],
      ['a malformed CSV', () => upload(`${HEADER}\n2026-01-01,"unclosed\n`), /^The CSV could not be read/],
      [
        'a request without a file',
        () => app.inject({ method: 'POST', url: '/imports', ...multipart([{ name: 'note', content: 'hi' }]) }),
        /^No file uploaded/,
      ],
      [
        'a request that is not multipart',
        () => app.inject({ method: 'POST', url: '/imports', payload: { file: 'x' } }),
        /multipart\/form-data/,
      ],
    ])('%s', async (_case, send, message) => {
      const { importId } = await importOk(csv100);

      const res = await send();

      expect(res.statusCode).toBe(400);
      expect(ApiError.parse(res.json()).message).toMatch(message);
      expect(await storedImports()).toEqual([expect.objectContaining({ id: importId })]);
      expect(await storedLines()).toHaveLength(100);
    });
  });

  it('refuses a file over the size limit with 413', async () => {
    const res = await upload(Buffer.alloc(MAX_UPLOAD_BYTES + 1, 'a'));
    expect(res.statusCode).toBe(413);
    expect(ApiError.parse(res.json()).message).toMatch(/too large/i);
    expect(await storedLines()).toEqual([]);
  });

  it('imports 20,000 rows in under 10 seconds', async () => {
    const csv = toCsv(generateInvoiceLines({ seed: 42, count: 20_000 }));

    const started = performance.now();
    const result = await importOk(csv);
    const seconds = (performance.now() - started) / 1000;

    expect(result).toMatchObject({ imported: 20_000, rejected: 0 });
    expect(await db.$count(invoiceLines)).toBe(20_000);
    expect(seconds).toBeLessThan(10);
    console.info(`20,000-row import took ${seconds.toFixed(2)} s`);
  }, 30_000);
});
