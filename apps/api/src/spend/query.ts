import { PAGE_SIZE, UNCATEGORIZED, type SortColumn, type SpendPage, type SpendQuery } from '@spend-lens/shared';
import { and, eq, gte, ilike, isNull, lte, sql, type SQL } from 'drizzle-orm';
import type { AnyPgColumn } from 'drizzle-orm/pg-core';
import type { Db } from '../db/client';
import { invoiceLines } from '../db/schema';

const SORTABLE: Record<SortColumn, AnyPgColumn> = {
  date: invoiceLines.date,
  supplierName: invoiceLines.supplierName,
  description: invoiceLines.description,
  category: invoiceLines.category,
  quantity: invoiceLines.quantity,
  unitPrice: invoiceLines.unitPrice,
  amount: invoiceLines.amount,
  currency: invoiceLines.currency,
  businessUnit: invoiceLines.businessUnit,
};

/** Makes %, _ and \ match themselves in a LIKE pattern (backslash is Postgres's default escape). */
export const escapeLike = (text: string) => text.replace(/[\\%_]/g, (c) => `\\${c}`);

export function spendFilters(q: SpendQuery): SQL | undefined {
  const conditions: (SQL | undefined)[] = [
    q.supplier !== undefined ? ilike(invoiceLines.supplierName, `%${escapeLike(q.supplier)}%`) : undefined,
    q.category === UNCATEGORIZED
      ? isNull(invoiceLines.category)
      : q.category !== undefined
        ? eq(invoiceLines.category, q.category)
        : undefined,
    q.from !== undefined ? gte(invoiceLines.date, q.from) : undefined,
    q.to !== undefined ? lte(invoiceLines.date, q.to) : undefined,
    q.min !== undefined ? gte(invoiceLines.amount, q.min) : undefined,
    q.max !== undefined ? lte(invoiceLines.amount, q.max) : undefined,
  ];
  return and(...conditions);
}

/**
 * Sorted column, then id in the same direction, so the order is total and pages never
 * overlap or skip a row. Empty values (only category can be empty) sort last either way.
 * `nulls last` is added for category only: on a column that can't be empty it changes nothing
 * but stops Postgres reading an index backwards (newest first on the (date, id) index).
 */
export function spendOrder(q: SpendQuery): SQL[] {
  const dir = sql.raw(q.dir === 'asc' ? 'asc' : 'desc');
  const nulls = sql.raw(q.sort === 'category' ? ' nulls last' : '');
  return [sql`${SORTABLE[q.sort]} ${dir}${nulls}`, sql`${invoiceLines.id} ${dir}`];
}

/** One page of lines plus the number matching the filters, read from one snapshot. */
export async function findSpendPage(db: Db, q: SpendQuery): Promise<SpendPage> {
  const where = spendFilters(q);
  return db.transaction(
    async (tx) => {
      const rows = await tx
        .select({
          id: invoiceLines.id,
          date: invoiceLines.date,
          supplierName: invoiceLines.supplierName,
          description: invoiceLines.description,
          category: invoiceLines.category,
          quantity: invoiceLines.quantity,
          unitPrice: invoiceLines.unitPrice,
          amount: invoiceLines.amount,
          currency: invoiceLines.currency,
          businessUnit: invoiceLines.businessUnit,
        })
        .from(invoiceLines)
        .where(where)
        .orderBy(...spendOrder(q))
        .limit(PAGE_SIZE)
        .offset((q.page - 1) * PAGE_SIZE);
      const total = await tx.$count(invoiceLines, where);
      // Categories are stored as text; the import only ever writes valid ones.
      return { rows: rows as SpendPage['rows'], page: q.page, pageSize: PAGE_SIZE, total };
    },
    // An import running at the same time can't make total disagree with rows.
    { isolationLevel: 'repeatable read', accessMode: 'read only' },
  );
}
