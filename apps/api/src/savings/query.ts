import {
  PAGE_SIZE,
  type CurrencyCode,
  type PriceDifferences,
  type PriceQuery,
  type PriceRow,
  type PriceSupplier,
  type TailQuery,
  type TailSpend,
} from '@spend-lens/shared';
import { sql, type SQL } from 'drizzle-orm';
import type { Db } from '../db/client';

type Tx = Parameters<Parameters<Db['transaction']>[0]>[0];

const rows = <T>(tx: Tx, query: SQL) => tx.execute(query) as unknown as Promise<T[]>;

/** Both sections read one snapshot, so an import running at the same time can't split them. */
const SNAPSHOT = { isolationLevel: 'repeatable read', accessMode: 'read only' } as const;

/** Money sums stay numeric in Postgres; round(…, 2)::text keeps 2 places, even for an empty sum. */
const money = (expr: SQL) => sql`round(coalesce(${expr}, 0), 2)::text`;

type Scope = Pick<TailSpend, 'year' | 'currency' | 'years' | 'currencies'>;

/**
 * The year and currency to show, and the others to offer. No year asked for: the latest with
 * lines. No currency: the year's largest. `where` is null when there is nothing to read.
 */
async function findScope(tx: Tx, query: { year?: number | undefined; currency?: CurrencyCode | undefined }) {
  const years = (
    await rows<{ year: number }>(
      tx,
      sql`select distinct extract(year from date)::int as year from invoice_lines order by year desc`,
    )
  ).map((r) => r.year);
  const year = query.year ?? years[0] ?? null;
  if (year === null) return { scope: { year, currency: null, years, currencies: [] } satisfies Scope, where: null };

  // A date range, not extract(year …) = …, so a future index on date would be used.
  const inYear = sql`date >= ${`${year}-01-01`}::date and date < ${`${year + 1}-01-01`}::date`;
  const currencies = (
    await rows<{ currency: string }>(
      tx,
      sql`select currency from invoice_lines where ${inYear}
          group by currency order by sum(amount) desc, currency asc`,
    )
  ).map((r) => r.currency);
  const currency = query.currency ?? currencies[0] ?? null;
  const scope: Scope = { year, currency, years, currencies };
  return { scope, where: currency === null ? null : sql`${inYear} and currency = ${currency}` };
}

const offset = (page: number) => (page - 1) * PAGE_SIZE;

/** Suppliers whose total for the year (in one currency) is under `under`, smallest first. */
export async function findTailSpend(db: Db, query: TailQuery): Promise<TailSpend> {
  return db.transaction(async (tx) => {
    const { scope, where } = await findScope(tx, query);
    const empty = { suppliers: 0, amount: '0.00', allSuppliers: 0, spend: '0.00', rows: [] };
    if (where === null) return { ...scope, under: query.under, page: query.page, ...empty };

    const perSupplier = sql`per_supplier as (
      select supplier_name, sum(amount) as amount, count(*)::int as lines
      from invoice_lines where ${where} group by supplier_name)`;
    const isTail = sql`amount < ${query.under}::numeric`;

    const [totals] = await rows<{ suppliers: number; amount: string; allSuppliers: number; spend: string }>(
      tx,
      sql`with ${perSupplier}
          select count(*) filter (where ${isTail})::int as suppliers,
                 ${money(sql`sum(amount) filter (where ${isTail})`)} as amount,
                 count(*)::int as "allSuppliers",
                 ${money(sql`sum(amount)`)} as spend
          from per_supplier`,
    );
    const page = await rows<{ supplier: string; amount: string; lines: number }>(
      tx,
      sql`with ${perSupplier}
          select supplier_name as supplier, ${money(sql`amount`)} as amount, lines
          from per_supplier where ${isTail}
          order by per_supplier.amount asc, supplier_name asc
          limit ${PAGE_SIZE} offset ${offset(query.page)}`,
    );
    return { ...scope, under: query.under, page: query.page, ...totals!, rows: page };
  }, SNAPSHOT);
}

/**
 * Descriptions bought from 2 or more suppliers at 2 or more unit prices, largest saving first.
 * Saving: for each line, (unit price − the description's lowest unit price) × quantity, summed.
 */
export async function findPriceDifferences(db: Db, query: PriceQuery): Promise<PriceDifferences> {
  return db.transaction(async (tx) => {
    const { scope, where } = await findScope(tx, query);
    if (where === null) return { ...scope, descriptions: 0, saving: '0.00', spend: '0.00', page: query.page, rows: [] };

    // Each line with its description's lowest price; then one row per description that has a
    // price difference. Exact: a 2-decimal price times a whole quantity, all in numeric.
    const withLowest = sql`priced as (
      select description, supplier_name, quantity, unit_price, amount,
             min(unit_price) over (partition by description) as lowest
      from invoice_lines where ${where})`;
    const differences = sql`${withLowest}, differences as (
      select description,
             count(distinct supplier_name)::int as suppliers,
             count(*)::int as lines,
             sum(quantity)::bigint as quantity,
             sum(amount) as amount,
             min(unit_price) as lowest,
             -- the first by name among the suppliers that charged the lowest price
             min(supplier_name) filter (where unit_price = lowest) as lowest_supplier,
             max(unit_price) as highest,
             sum((unit_price - lowest) * quantity) as saving
      from priced group by description
      having count(distinct supplier_name) >= 2 and min(unit_price) <> max(unit_price))`;

    const [totals] = await rows<{ descriptions: number; saving: string; spend: string }>(
      tx,
      sql`with ${differences}
          select count(*)::int as descriptions, ${money(sql`sum(saving)`)} as saving,
                 (select ${money(sql`sum(amount)`)} from invoice_lines where ${where}) as spend
          from differences`,
    );

    const page = await rows<{
      description: string;
      suppliers: number;
      lines: number;
      quantity: string;
      amount: string;
      lowest: string;
      lowestSupplier: string;
      highest: string;
      saving: string;
    }>(
      tx,
      sql`with ${differences}
          select description, suppliers, lines, quantity::text as quantity, ${money(sql`amount`)} as amount,
                 lowest::text as lowest, lowest_supplier as "lowestSupplier", highest::text as highest,
                 ${money(sql`saving`)} as saving
          from differences
          order by differences.saving desc, description asc
          limit ${PAGE_SIZE} offset ${offset(query.page)}`,
    );

    const bySupplier = new Map<string, PriceSupplier[]>();
    if (page.length > 0) {
      const descriptions = sql.join(
        page.map((r) => sql`${r.description}`),
        sql`, `,
      );
      const supplierRows = await rows<{
        description: string;
        supplier: string;
        minPrice: string;
        maxPrice: string;
        lines: number;
        quantity: string;
        amount: string;
        saving: string;
      }>(
        tx,
        sql`with ${withLowest}
            select description, supplier_name as supplier,
                   min(unit_price)::text as "minPrice", max(unit_price)::text as "maxPrice",
                   count(*)::int as lines, sum(quantity)::text as quantity,
                   ${money(sql`sum(amount)`)} as amount,
                   ${money(sql`sum((unit_price - lowest) * quantity)`)} as saving
            from priced where description in (${descriptions})
            group by description, supplier_name
            order by description, min(unit_price) asc, supplier_name asc`,
      );
      for (const { description, quantity, ...s } of supplierRows) {
        const list = bySupplier.get(description) ?? [];
        list.push({ ...s, quantity: Number(quantity) });
        bySupplier.set(description, list);
      }
    }

    const priceRows: PriceRow[] = page.map((r) => ({
      description: r.description,
      suppliers: r.suppliers,
      lines: r.lines,
      quantity: Number(r.quantity),
      amount: r.amount,
      lowest: { price: r.lowest, supplier: r.lowestSupplier },
      highest: r.highest,
      saving: r.saving,
      bySupplier: bySupplier.get(r.description) ?? [],
    }));
    return { ...scope, ...totals!, page: query.page, rows: priceRows };
  }, SNAPSHOT);
}
