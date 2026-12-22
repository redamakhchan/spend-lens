import { z } from 'zod';
import { CATEGORIES, InvoiceLineFields, moneyToCents, type InvoiceLine, type Money } from './invoice-line';

/** Rows per page. Fixed: it is not a query parameter. */
export const PAGE_SIZE = 50;
/** Far beyond any real page; keeps OFFSET sane for a hand-typed URL. */
export const MAX_PAGE = 100_000;

/** Every table column can be sorted. */
export const SORT_COLUMNS = [
  'date',
  'supplierName',
  'description',
  'category',
  'quantity',
  'unitPrice',
  'amount',
  'currency',
  'businessUnit',
] as const satisfies readonly (keyof InvoiceLine)[];
export type SortColumn = (typeof SORT_COLUMNS)[number];

export const SORT_DIRS = ['asc', 'desc'] as const;
export type SortDir = (typeof SORT_DIRS)[number];

export const DEFAULT_SORT: SortColumn = 'date';
export const DEFAULT_DIR: SortDir = 'desc';

/** Category filter value for lines without a category. */
export const UNCATEGORIZED = 'none';
export const CATEGORY_FILTERS = [...CATEGORIES, UNCATEGORIZED] as const;
export type CategoryFilter = (typeof CATEGORY_FILTERS)[number];

/** Optional text: trimmed, and an empty value means "not set". */
const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max, { error: `At most ${max} characters` })
    .transform((s) => (s === '' ? undefined : s))
    .optional();

/** A typed amount: accepts "100", "100.5" or "100.50" and normalises it to "100.50". */
export const MoneyInput = z
  .string()
  .trim()
  .regex(/^\d{1,12}(\.\d{1,2})?$/, { error: 'Expected an amount such as 100 or 99.50' })
  .transform((s): Money => {
    const [whole, frac = ''] = s.split('.');
    return `${BigInt(whole!)}.${frac.padEnd(2, '0')}`;
  });

const moneyFilter = MoneyInput.optional();

/** One rule per query parameter. Each reads the raw URL string. */
export const SpendQueryFields = {
  page: z
    .string()
    .regex(/^\d+$/, { error: 'Expected a whole number of at least 1' })
    .transform(Number)
    .pipe(
      z
        .number()
        .min(1, { error: 'Expected a whole number of at least 1' })
        .max(MAX_PAGE, { error: `At most ${MAX_PAGE}` }),
    )
    .default(1),
  sort: z.enum(SORT_COLUMNS, { error: `Expected one of: ${SORT_COLUMNS.join(', ')}` }).default(DEFAULT_SORT),
  dir: z.enum(SORT_DIRS, { error: 'Expected asc or desc' }).default(DEFAULT_DIR),
  supplier: optionalText(200),
  category: z.enum(CATEGORY_FILTERS, { error: `Expected a category or "${UNCATEGORIZED}"` }).optional(),
  from: InvoiceLineFields.date.optional(),
  to: InvoiceLineFields.date.optional(),
  min: moneyFilter,
  max: moneyFilter,
};

export type SpendQuery = {
  page: number;
  sort: SortColumn;
  dir: SortDir;
  supplier?: string | undefined;
  category?: CategoryFilter | undefined;
  from?: string | undefined;
  to?: string | undefined;
  min?: Money | undefined;
  max?: Money | undefined;
};
export type SpendParam = keyof typeof SpendQueryFields;
export const SPEND_PARAMS = Object.keys(SpendQueryFields) as SpendParam[];

/** Pairs where the first must not be after the second. */
const RANGES = [
  { low: 'from', high: 'to', message: '"from" must not be after "to"', inOrder: (a: string, b: string) => a <= b },
  {
    low: 'min',
    high: 'max',
    message: '"min" must not be above "max"',
    inOrder: (a: string, b: string) => moneyToCents(a) <= moneyToCents(b),
  },
] as const;

const outOfOrder = (q: Partial<SpendQuery>) =>
  RANGES.filter(({ low, high, inOrder }) => q[low] !== undefined && q[high] !== undefined && !inOrder(q[low]!, q[high]!));

/**
 * Strict: the API's query-string rule. Any bad value is an error, reported by parameter name.
 * Unknown parameters are ignored.
 */
export const SpendQuery: z.ZodType<SpendQuery, Record<string, unknown>> = RANGES.reduce<
  z.ZodType<SpendQuery, Record<string, unknown>>
>(
  (schema, range) =>
    schema.refine((q) => !outOfOrder(q).includes(range), {
      path: [range.high],
      error: range.message,
      // Only once every field is valid: comparing a bad value would be meaningless (or throw).
      when: (payload) => payload.issues.length === 0,
    }),
  z.object(SpendQueryFields),
);

/** The query with every default: the plain /spend view. */
export const DEFAULT_SPEND_QUERY: SpendQuery = { page: 1, sort: DEFAULT_SORT, dir: DEFAULT_DIR };

/**
 * Forgiving: the web's reading of the URL. A bad parameter is dropped and the rest is kept,
 * so an old or hand-edited link still opens. A range in the wrong order drops both ends.
 */
export function parseSpendSearch(params: URLSearchParams): SpendQuery {
  const query: Record<string, unknown> = {};
  for (const name of SPEND_PARAMS) {
    const raw = params.get(name) ?? undefined;
    const field = SpendQueryFields[name] as z.ZodType;
    const parsed = field.safeParse(raw);
    query[name] = parsed.success ? parsed.data : field.parse(undefined);
  }
  const result = query as SpendQuery;
  for (const { low, high } of outOfOrder(result)) {
    delete result[low];
    delete result[high];
  }
  for (const key of SPEND_PARAMS) if (result[key] === undefined) delete result[key];
  return result;
}

/**
 * Writes a query as URL parameters, leaving out defaults so links stay short: the default
 * view is plain /spend. Sort and direction are written together unless both are the default.
 */
export function toSpendSearch(query: SpendQuery): URLSearchParams {
  const params = new URLSearchParams();
  for (const name of ['supplier', 'category', 'from', 'to', 'min', 'max'] as const) {
    const value = query[name];
    if (value !== undefined) params.set(name, value);
  }
  if (query.sort !== DEFAULT_SORT || query.dir !== DEFAULT_DIR) {
    params.set('sort', query.sort);
    params.set('dir', query.dir);
  }
  if (query.page !== 1) params.set('page', String(query.page));
  return params;
}

/** True when any filter (not sort or page) is set. */
export const hasFilters = (q: SpendQuery) =>
  q.supplier !== undefined ||
  q.category !== undefined ||
  q.from !== undefined ||
  q.to !== undefined ||
  q.min !== undefined ||
  q.max !== undefined;

/** A stored line as the table shows it. */
export const InvoiceLineRow = z.object({ id: z.number().int().positive(), ...InvoiceLineFields });
export type InvoiceLineRow = z.infer<typeof InvoiceLineRow>;

export const SpendPage = z.object({
  rows: z.array(InvoiceLineRow).max(PAGE_SIZE),
  page: z.number().int().min(1),
  pageSize: z.literal(PAGE_SIZE),
  /** Rows matching the filters, across all pages. */
  total: z.number().int().nonnegative(),
});
export type SpendPage = z.infer<typeof SpendPage>;
