import { TOP_SUPPLIERS, type CurrencyCode, type Overview, type OverviewQuery } from '@spend-lens/shared';
import { asc, desc, eq, sql } from 'drizzle-orm';
import type { Db } from '../db/client';
import { invoiceLines } from '../db/schema';

// Sums stay numeric in Postgres and come back as strings. round(…, 2) keeps two places even
// for the empty sum (coalesce with a bare 0 would return "0").
const amount = sql<string>`round(coalesce(sum(${invoiceLines.amount}), 0), 2)`;
const lines = sql<number>`count(*)`.mapWith(Number);

/**
 * Totals, spend by category and the top suppliers for one currency, read from one snapshot.
 * Amounts in different currencies are never added together.
 */
export async function findOverview(db: Db, query: OverviewQuery): Promise<Overview> {
  return db.transaction(
    async (tx) => {
      const currencies = await tx
        .select({ currency: invoiceLines.currency, amount, lines })
        .from(invoiceLines)
        .groupBy(invoiceLines.currency)
        .orderBy(desc(amount), asc(invoiceLines.currency));

      // No currency asked for: the largest. None at all: there is no data.
      const currency: CurrencyCode | null = query.currency ?? currencies[0]?.currency ?? null;
      if (currency === null) return emptyOverview(null, currencies);

      const inCurrency = eq(invoiceLines.currency, currency);

      const [totals] = await tx
        .select({
          amount,
          lines,
          suppliers: sql<number>`count(distinct ${invoiceLines.supplierName})`.mapWith(Number),
          from: sql<string | null>`min(${invoiceLines.date})`.mapWith(invoiceLines.date),
          to: sql<string | null>`max(${invoiceLines.date})`.mapWith(invoiceLines.date),
        })
        .from(invoiceLines)
        .where(inCurrency);

      const byCategory = await tx
        .select({ category: invoiceLines.category, amount, lines })
        .from(invoiceLines)
        .where(inCurrency)
        .groupBy(invoiceLines.category)
        .orderBy(desc(amount), sql`${invoiceLines.category} asc nulls last`);

      const topSuppliers = await tx
        .select({ supplier: invoiceLines.supplierName, amount, lines })
        .from(invoiceLines)
        .where(inCurrency)
        .groupBy(invoiceLines.supplierName)
        .orderBy(desc(amount), asc(invoiceLines.supplierName))
        .limit(TOP_SUPPLIERS);

      return {
        currency,
        currencies,
        // An aggregate without group by always returns one row.
        totals: { ...totals!, from: totals!.from ?? null, to: totals!.to ?? null },
        // Categories are stored as text; the import only ever writes valid ones.
        byCategory: byCategory as Overview['byCategory'],
        topSuppliers,
      };
    },
    // An import running at the same time can't make the sections disagree.
    { isolationLevel: 'repeatable read', accessMode: 'read only' },
  );
}

function emptyOverview(currency: CurrencyCode | null, currencies: Overview['currencies']): Overview {
  return {
    currency,
    currencies,
    totals: { amount: '0.00', lines: 0, suppliers: 0, from: null, to: null },
    byCategory: [],
    topSuppliers: [],
  };
}
