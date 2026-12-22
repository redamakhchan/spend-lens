import { eq } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import { useTestDb } from '../test/db';
import { imports, invoiceLines } from './schema';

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
});
