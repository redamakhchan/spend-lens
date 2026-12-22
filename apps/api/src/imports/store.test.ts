import { generateInvoiceLines } from '@spend-lens/seed';
import { count, eq } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import { categorySuggestions, imports, invoiceLines, supplierMergeLines, supplierMerges } from '../db/schema';
import { useTestDb } from '../test/db';
import { replaceImport } from './store';

const db = useTestDb();
const LINES = generateInvoiceLines({ seed: 42, count: 20 });
const rows = async (
  table: typeof imports | typeof invoiceLines | typeof supplierMerges | typeof supplierMergeLines | typeof categorySuggestions,
) =>
  (await db.select({ n: count() }).from(table))[0]!.n;

describe('replaceImport', () => {
  it('replaces the previous import and its lines', async () => {
    await replaceImport(db, { filename: 'a.csv', lines: LINES, rejected: 0 });
    await replaceImport(db, { filename: 'b.csv', lines: LINES.slice(0, 5), rejected: 1 });
    expect(await rows(imports)).toBe(1);
    expect(await rows(invoiceLines)).toBe(5);
  });

  it('also clears supplier merges: a new import starts with no merge history', async () => {
    await replaceImport(db, { filename: 'a.csv', lines: LINES, rejected: 0 });
    const [line] = await db.select({ id: invoiceLines.id, name: invoiceLines.supplierName }).from(invoiceLines).limit(1);
    const [merge] = await db.insert(supplierMerges).values({ intoName: 'Merged' }).returning({ id: supplierMerges.id });
    await db.insert(supplierMergeLines).values({ mergeId: merge!.id, lineId: line!.id, previousName: line!.name });
    await db.update(invoiceLines).set({ supplierName: 'Merged' }).where(eq(invoiceLines.id, line!.id));

    await replaceImport(db, { filename: 'b.csv', lines: LINES, rejected: 0 });

    expect(await rows(supplierMerges)).toBe(0);
    expect(await rows(supplierMergeLines)).toBe(0);
    expect(await rows(invoiceLines)).toBe(LINES.length);
  });

  it('also clears category suggestions: a new import starts with none, rejected ones included', async () => {
    await replaceImport(db, { filename: 'a.csv', lines: LINES, rejected: 0 });
    await db.insert(categorySuggestions).values([
      { description: 'Train ticket', category: 'Travel', confidence: '1.00', source: 'keywords' },
      { description: 'Hotel', category: 'Travel', confidence: '1.00', source: 'keywords', status: 'rejected' },
    ]);

    await replaceImport(db, { filename: 'b.csv', lines: LINES, rejected: 0 });

    expect(await rows(categorySuggestions)).toBe(0);
    expect(await rows(invoiceLines)).toBe(LINES.length);
  });
});
