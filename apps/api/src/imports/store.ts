import type { InvoiceLine } from '@spend-lens/shared';
import { sql } from 'drizzle-orm';
import type { Db } from '../db/client';
import { categorySuggestions, imports, invoiceLines, supplierMergeLines, supplierMerges } from '../db/schema';

/** 1,000 rows × 11 columns stays far under Postgres's 65,535 parameters per statement. */
const BATCH_SIZE = 1_000;

/**
 * Replaces all data with this import, in one transaction: if any insert fails, the previous
 * import and its lines are still there. Returns the new import's id.
 */
export async function replaceImport(
  db: Db,
  { filename, lines, rejected }: { filename: string; lines: InvoiceLine[]; rejected: number },
): Promise<number> {
  return db.transaction(async (tx) => {
    // No RESTART IDENTITY: import ids keep counting up, so an old id is never reused.
    // Supplier merges and category suggestions belong to the lines they describe, so a new
    // import starts with none.
    // (Postgres refuses to truncate a table that another table's foreign key points at, so
    // every table in the chain is named here; no CASCADE, so a new table can't be emptied
    // by accident.)
    await tx.execute(sql`truncate table ${categorySuggestions}, ${supplierMergeLines}, ${supplierMerges}, ${invoiceLines}, ${imports}`);

    const [created] = await tx
      .insert(imports)
      .values({ filename, imported: lines.length, rejected })
      .returning({ id: imports.id });
    const importId = created!.id;

    for (let start = 0; start < lines.length; start += BATCH_SIZE) {
      await tx.insert(invoiceLines).values(lines.slice(start, start + BATCH_SIZE).map((line) => ({ ...line, importId })));
    }
    return importId;
  });
}
