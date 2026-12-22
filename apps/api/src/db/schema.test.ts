import { eq } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import { useTestDb } from '../test/db';
import { categorySuggestions, imports, invoiceLines } from './schema';

const db = useTestDb();

const line = {
  date: '2026-03-04',
  supplierName: 'Brightline Media, LLC',
  description: 'Toner cartridge black',
  category: null,
  quantity: 1,
  unitPrice: '999999999.99',
  amount: '999999999.99',
  currency: 'USD',
  businessUnit: 'R&D',
};

async function insertImport() {
  const [row] = await db.insert(imports).values({ filename: 'a.csv', imported: 1, rejected: 0 }).returning();
  return row!;
}

describe('database schema', () => {
  it('stores and returns money as exact strings, even at the largest allowed value', async () => {
    const { id: importId } = await insertImport();
    // 999,999,999,999.99 is the most numeric(14,2) and the shared Money rule allow.
    await db.insert(invoiceLines).values({ ...line, importId, amount: '999999999999.99' });
    await db.insert(invoiceLines).values({ ...line, importId, unitPrice: '0.10', amount: '0.30', quantity: 3 });

    const rows = await db.select().from(invoiceLines).orderBy(invoiceLines.id);
    expect(rows.map((r) => [r.unitPrice, r.amount])).toEqual([
      ['999999999.99', '999999999999.99'],
      ['0.10', '0.30'],
    ]);
    expect(rows[0]).toMatchObject({ date: '2026-03-04', category: null, quantity: 1, currency: 'USD' });
  });

  it('records when an import happened', async () => {
    const before = Date.now();
    const row = await insertImport();
    expect(row.createdAt.getTime()).toBeGreaterThanOrEqual(before - 5_000);
  });

  it('deletes the lines of an import with it', async () => {
    const { id: importId } = await insertImport();
    await db.insert(invoiceLines).values({ ...line, importId });

    await db.delete(imports).where(eq(imports.id, importId));

    expect(await db.select().from(invoiceLines)).toEqual([]);
  });

  it('refuses a line without an import', async () => {
    await expect(
      db.insert(invoiceLines).values({ ...line, importId: 999 }),
    ).rejects.toThrow();
  });

  describe('category suggestions', () => {
    const suggestion = { description: 'Train ticket', category: 'Travel', confidence: '0.75', source: 'keywords' };
    /** The constraint Postgres names when it refuses a write (drizzle wraps the driver error). */
    const refusedBy = async (write: Promise<unknown>) => {
      const error = await write.then(() => null, (e: unknown) => e as { cause?: { constraint_name?: string } });
      return error?.cause?.constraint_name ?? 'not refused';
    };

    it('starts pending, keeps the confidence exact and records when it was made', async () => {
      const [row] = await db.insert(categorySuggestions).values(suggestion).returning();
      expect(row).toMatchObject({ ...suggestion, status: 'pending' });
      expect(Date.parse(row!.createdAt)).toBeGreaterThan(Date.now() - 60_000);
    });

    it('holds one suggestion per description', async () => {
      await db.insert(categorySuggestions).values(suggestion);
      expect(await refusedBy(db.insert(categorySuggestions).values({ ...suggestion, category: 'Marketing' }))).toBe(
        'category_suggestions_description_unique',
      );
    });

    it('refuses a confidence outside 0–1, an unknown source or an unknown status', async () => {
      const insert = (values: Partial<typeof categorySuggestions.$inferInsert>) =>
        refusedBy(db.insert(categorySuggestions).values({ ...suggestion, ...values }));
      expect(await insert({ confidence: '1.01' })).toBe('category_suggestions_confidence_check');
      expect(await insert({ confidence: '-0.01' })).toBe('category_suggestions_confidence_check');
      expect(await insert({ source: 'gemini' })).toBe('category_suggestions_source_check');
      expect(await insert({ status: 'maybe' })).toBe('category_suggestions_status_check');
      expect(await insert({ confidence: '1.00', source: 'openai', status: 'rejected' })).toBe('not refused');
    });
  });
});
