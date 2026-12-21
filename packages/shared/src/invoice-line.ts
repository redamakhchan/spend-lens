import { z } from 'zod';

export const CATEGORIES = [
  'IT Hardware',
  'Software & SaaS',
  'Office Supplies',
  'Facilities & Maintenance',
  'Professional Services',
  'Marketing',
  'Travel',
  'Logistics & Freight',
  'Utilities',
  'Raw Materials',
] as const;

export const Category = z.enum(CATEGORIES, { error: `Expected one of: ${CATEGORIES.join(', ')}` });
export type Category = z.infer<typeof Category>;

/**
 * Non-negative decimal with exactly 2 places, e.g. "1234.50". Kept as a string to avoid float drift.
 * At most 12 digits before the point, so it fits Postgres numeric(14,2).
 */
export const Money = z.string().regex(/^\d{1,12}\.\d{2}$/, 'Expected a decimal with 2 places, e.g. 1234.50');
export type Money = z.infer<typeof Money>;

/** ISO 4217 code, e.g. "USD". */
export const CurrencyCode = z.string().regex(/^[A-Z]{3}$/, 'Expected a 3-letter ISO 4217 code');
export type CurrencyCode = z.infer<typeof CurrencyCode>;

export const MAX_QUANTITY = 1_000_000;
export const QUANTITY_MESSAGE = 'Expected a whole number greater than 0';

const text = (max: number) =>
  z.string().trim().min(1, { error: 'Required' }).max(max, { error: `At most ${max} characters` });

/** Field rules, shared by InvoiceLine and the CSV import record so each rule exists once. */
export const InvoiceLineFields = {
  date: z.iso.date({ error: 'Expected a valid date (YYYY-MM-DD)' }),
  supplierName: text(200),
  description: text(500),
  /** null when the line has no category. */
  category: Category.nullable(),
  quantity: z
    .number({ error: QUANTITY_MESSAGE })
    .int({ error: QUANTITY_MESSAGE })
    .positive({ error: QUANTITY_MESSAGE })
    .max(MAX_QUANTITY, { error: `At most ${MAX_QUANTITY.toLocaleString('en-US')}` }),
  unitPrice: Money,
  /** quantity × unitPrice */
  amount: Money,
  currency: CurrencyCode,
  businessUnit: text(100),
};

/** Exact cents of a valid Money string. */
export function moneyToCents(money: Money): bigint {
  const [whole = '0', frac = '00'] = money.split('.');
  return BigInt(whole) * 100n + BigInt(frac);
}

export function centsToMoney(cents: bigint): Money {
  const sign = cents < 0n ? '-' : '';
  const abs = cents < 0n ? -cents : cents;
  return `${sign}${abs / 100n}.${String(abs % 100n).padStart(2, '0')}`;
}

/** The expected amount, as Money, when it doesn't equal quantity × unit price; otherwise null. */
export function amountMismatch(quantity: number, unitPrice: Money, amount: Money): Money | null {
  const expected = BigInt(quantity) * moneyToCents(unitPrice);
  return expected === moneyToCents(amount) ? null : centsToMoney(expected);
}

type AmountParts = [quantity: number, unitPrice: Money, amount: Money];

/**
 * Refine arguments checking amount = quantity × unit price, reported under the `amount` key.
 * Runs only when every field passed, so a bad quantity or price is reported once, not again
 * as a wrong amount.
 */
export function amountRefinement<T>(
  parts: (value: T) => AmountParts,
): [check: (value: T) => boolean, params: z.core.$ZodCustomParams] {
  return [
    (value) => amountMismatch(...parts(value)) === null,
    {
      path: ['amount'],
      error: (issue) => `Expected quantity × unit price = ${amountMismatch(...parts(issue.input as T))}`,
      when: (payload) => payload.issues.length === 0,
    },
  ];
}

export const InvoiceLine = z
  .object(InvoiceLineFields)
  .refine(...amountRefinement((l: { quantity: number; unitPrice: Money; amount: Money }) => [l.quantity, l.unitPrice, l.amount]));
export type InvoiceLine = z.infer<typeof InvoiceLine>;

/** CSV header, in column order, mapped to InvoiceLine fields. */
export const INVOICE_CSV_COLUMNS = [
  ['date', 'date'],
  ['supplier_name', 'supplierName'],
  ['description', 'description'],
  ['category', 'category'],
  ['quantity', 'quantity'],
  ['unit_price', 'unitPrice'],
  ['amount', 'amount'],
  ['currency', 'currency'],
  ['business_unit', 'businessUnit'],
] as const satisfies ReadonlyArray<readonly [string, keyof InvoiceLine]>;
