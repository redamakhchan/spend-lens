import { z } from 'zod';
import { CurrencyCode, Money, moneyToCents } from './invoice-line';
import { MoneySum, SupplierTotal } from './overview';
import { MoneyInput, PAGE_SIZE, SpendQueryFields } from './spend';

/** Tail spend: suppliers whose total for the year is under this amount (strictly). */
export const DEFAULT_TAIL_UNDER: Money = '10000.00';

const YEAR_MESSAGE = 'Expected a 4-digit year';

/** A calendar year of the invoice date, from the URL ("2026"). */
const yearParam = z
  .string()
  .regex(/^\d{4}$/, { error: YEAR_MESSAGE })
  .transform(Number)
  .pipe(z.number().int().min(1000, { error: YEAR_MESSAGE }));

/** The tail amount, as typed on the page or sent in the URL: a positive amount such as "10000". */
export const TailUnder = MoneyInput.refine((m) => moneyToCents(m) > 0n, { error: 'Expected an amount more than 0' });

/** Parameters both savings routes read. Each reads the raw URL string. */
export const SavingsQueryFields = {
  /** Omitted: the latest year with invoice lines. */
  year: yearParam.optional(),
  /** Omitted: the currency with the largest total in that year. */
  currency: CurrencyCode.optional(),
  page: SpendQueryFields.page,
};

/**
 * GET /savings/tail query, for the API: a bad value is a 400, reported by parameter name.
 * Unknown parameters are ignored, as on /invoice-lines and /overview.
 */
export const TailQuery = z.object({ ...SavingsQueryFields, under: TailUnder.default(DEFAULT_TAIL_UNDER) });
export type TailQuery = z.infer<typeof TailQuery>;

/** GET /savings/prices query, for the API. */
export const PriceQuery = z.object(SavingsQueryFields);
export type PriceQuery = z.infer<typeof PriceQuery>;

/** Everything the /savings page keeps in its URL: one year and currency for both sections. */
export type SavingsSearch = {
  year?: number | undefined;
  currency?: CurrencyCode | undefined;
  under: Money;
  tailPage: number;
  pricePage: number;
};

export const DEFAULT_SAVINGS_SEARCH: SavingsSearch = { under: DEFAULT_TAIL_UNDER, tailPage: 1, pricePage: 1 };

/** Each URL parameter and the rule that reads it. */
const SEARCH_FIELDS = {
  year: SavingsQueryFields.year,
  currency: SavingsQueryFields.currency,
  under: TailUnder.default(DEFAULT_TAIL_UNDER),
  tailPage: SpendQueryFields.page,
  pricePage: SpendQueryFields.page,
} as const;

/**
 * Forgiving: the web's reading of the URL. A bad parameter falls back to its default and the
 * rest is kept, so an old or hand-edited link still opens.
 */
export function parseSavingsSearch(params: URLSearchParams): SavingsSearch {
  const search: Record<string, unknown> = {};
  for (const [name, field] of Object.entries(SEARCH_FIELDS) as [keyof SavingsSearch, z.ZodType][]) {
    const parsed = field.safeParse(params.get(name) ?? undefined);
    const value = parsed.success ? parsed.data : field.parse(undefined);
    if (value !== undefined) search[name] = value;
  }
  return search as SavingsSearch;
}

/** Writes the page's URL parameters, leaving out defaults: the default view is plain /savings. */
export function toSavingsSearch(search: SavingsSearch): URLSearchParams {
  const params = new URLSearchParams();
  if (search.year !== undefined) params.set('year', String(search.year));
  if (search.currency !== undefined) params.set('currency', search.currency);
  if (search.under !== DEFAULT_TAIL_UNDER) params.set('under', search.under);
  if (search.tailPage !== 1) params.set('tailPage', String(search.tailPage));
  if (search.pricePage !== 1) params.set('pricePage', String(search.pricePage));
  return params;
}

/** The tail route's query for a page URL (the API picks year and currency when they're absent). */
export const tailQueryOf = ({ year, currency, under, tailPage }: SavingsSearch): Partial<Record<keyof TailQuery, string>> =>
  withoutUndefined({ year: year?.toString(), currency, under, page: String(tailPage) });

/** The price route's query for a page URL. */
export const priceQueryOf = ({ year, currency, pricePage }: SavingsSearch): Partial<Record<keyof PriceQuery, string>> =>
  withoutUndefined({ year: year?.toString(), currency, page: String(pricePage) });

function withoutUndefined<T extends Record<string, string | undefined>>(o: T): Partial<Record<keyof T, string>> {
  return Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined)) as Partial<Record<keyof T, string>>;
}

/**
 * part / whole as a fraction (0.638 for 63.8%), for display only. Computed from exact cents;
 * 0 when the whole is 0.
 */
export function shareOf(part: MoneySum, whole: MoneySum): number {
  const w = moneyToCents(whole);
  if (w === 0n) return 0;
  // 6 decimal places of the fraction is far more than a percentage with one decimal needs.
  return Number((moneyToCents(part) * 1_000_000n) / w) / 1_000_000;
}

const count = z.number().int().nonnegative();

/** The year and currency a response is for, and the others the page can offer. */
const Scope = {
  /** null only when there are no invoice lines at all. */
  year: z.number().int().nullable(),
  currency: CurrencyCode.nullable(),
  /** Every year with lines, latest first. */
  years: z.array(z.number().int()),
  /** Every currency with lines in `year`, largest total first. */
  currencies: z.array(CurrencyCode),
};

/** GET /savings/tail. Every amount is in `currency` and `year`. */
export const TailSpend = z.object({
  ...Scope,
  under: Money,
  /** How many suppliers are in the tail, and their total. */
  suppliers: count,
  amount: MoneySum,
  /** Every supplier in the year and currency, and their total: the "of 89" and the share. */
  allSuppliers: count,
  spend: MoneySum,
  page: z.number().int().min(1),
  /** Smallest total first; ties by supplier name. */
  rows: z.array(SupplierTotal).max(PAGE_SIZE),
});
export type TailSpend = z.infer<typeof TailSpend>;

/** One supplier's prices for a description. */
export const PriceSupplier = z.object({
  supplier: z.string().min(1),
  minPrice: Money,
  maxPrice: Money,
  lines: count,
  quantity: count,
  amount: MoneySum,
  /** What this supplier's lines would have cost less at the description's lowest price. */
  saving: MoneySum,
});
export type PriceSupplier = z.infer<typeof PriceSupplier>;

/**
 * A description bought from 2 or more suppliers at 2 or more different unit prices.
 * The saving: for each line, (unit price − the lowest unit price for the description) × quantity,
 * summed. An upper bound: it ignores volume, quality and contract terms.
 */
export const PriceRow = z.object({
  description: z.string().min(1),
  suppliers: z.number().int().min(2),
  lines: count,
  quantity: count,
  amount: MoneySum,
  /** The lowest unit price and who charged it (the first by name if several did). */
  lowest: z.object({ price: Money, supplier: z.string().min(1) }),
  highest: Money,
  saving: MoneySum,
  /** Cheapest first (by lowest price, then name). */
  bySupplier: z.array(PriceSupplier).min(2),
});
export type PriceRow = z.infer<typeof PriceRow>;

/** GET /savings/prices. Every amount is in `currency` and `year`. */
export const PriceDifferences = z.object({
  ...Scope,
  /** How many descriptions have a price difference, and the possible saving over all of them. */
  descriptions: count,
  saving: MoneySum,
  /** All spend in the year and currency: the share. */
  spend: MoneySum,
  page: z.number().int().min(1),
  /** Largest saving first; ties by description. */
  rows: z.array(PriceRow).max(PAGE_SIZE),
});
export type PriceDifferences = z.infer<typeof PriceDifferences>;
