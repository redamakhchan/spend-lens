import { z } from 'zod';
import { Category, CurrencyCode } from './invoice-line';
import { DEFAULT_SPEND_QUERY, toSpendSearch, UNCATEGORIZED, type CategoryFilter, type SpendQuery } from './spend';

export const TOP_SUPPLIERS = 10;

/**
 * GET /overview query, for the API: a malformed currency is a 400. Unknown parameters are
 * ignored (as on /invoice-lines), so a shared link with e.g. utm_source still works.
 */
export const OverviewQuery = z.object({
  /** Omitted: the currency with the largest total. */
  currency: CurrencyCode.optional(),
});
export type OverviewQuery = z.infer<typeof OverviewQuery>;

/**
 * Forgiving: the web's reading of the URL. A bad currency is dropped, so the page falls back
 * to the default currency instead of failing.
 */
export function parseOverviewSearch(params: URLSearchParams): OverviewQuery {
  const parsed = CurrencyCode.safeParse(params.get('currency') ?? undefined);
  return parsed.success ? { currency: parsed.data } : {};
}

export function toOverviewSearch(query: OverviewQuery): URLSearchParams {
  const params = new URLSearchParams();
  if (query.currency !== undefined) params.set('currency', query.currency);
  return params;
}

/**
 * A sum of Money values, e.g. "120958.32". Unlike Money it has no 12-digit cap: a total of many
 * numeric(14,2) amounts can be longer. Still a string, never a float.
 */
export const MoneySum = z.string().regex(/^\d+\.\d{2}$/, 'Expected a decimal with 2 places, e.g. 1234.50');
export type MoneySum = z.infer<typeof MoneySum>;

const count = z.number().int().nonnegative();
const date = z.iso.date();

export const CurrencyTotal = z.object({ currency: CurrencyCode, amount: MoneySum, lines: count });
export type CurrencyTotal = z.infer<typeof CurrencyTotal>;

export const CategoryTotal = z.object({
  /** null: lines with no category. */
  category: Category.nullable(),
  amount: MoneySum,
  lines: count,
});
export type CategoryTotal = z.infer<typeof CategoryTotal>;

export const SupplierTotal = z.object({ supplier: z.string().min(1), amount: MoneySum, lines: count });
export type SupplierTotal = z.infer<typeof SupplierTotal>;

/** Every amount in one response is in `currency`; currencies are never added together. */
export const Overview = z.object({
  /** The currency shown; null only when there are no invoice lines at all. */
  currency: CurrencyCode.nullable(),
  /** Every currency in the data, largest total first. Lets the page offer the others. */
  currencies: z.array(CurrencyTotal),
  totals: z.object({
    amount: MoneySum,
    lines: count,
    /** Distinct supplier names, as written (duplicates are merged in SL-6). */
    suppliers: count,
    /** First and last invoice date; null when there are no lines in this currency. */
    from: date.nullable(),
    to: date.nullable(),
  }),
  /** Largest first; ties by category name, Uncategorized last. */
  byCategory: z.array(CategoryTotal).max(Category.options.length + 1),
  /** Largest first; ties by supplier name. */
  topSuppliers: z.array(SupplierTotal).max(TOP_SUPPLIERS),
});
export type Overview = z.infer<typeof Overview>;

/** The table's category filter for an overview row: null (no category) becomes "none". */
export const categoryFilter = (category: Category | null): CategoryFilter => category ?? UNCATEGORIZED;

type SpendFilters = Omit<Partial<SpendQuery>, 'page' | 'sort' | 'dir'>;

/** Link to the spend table with these filters, built with the table's own URL writer. */
export function spendHref(filters: SpendFilters): string {
  const search = toSpendSearch({ ...DEFAULT_SPEND_QUERY, ...filters }).toString();
  return search ? `/spend?${search}` : '/spend';
}
