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

export const Category = z.enum(CATEGORIES);
export type Category = z.infer<typeof Category>;

/** Non-negative decimal with exactly 2 places, e.g. "1234.50". Kept as a string to avoid float drift. */
export const Money = z.string().regex(/^\d+\.\d{2}$/, 'Expected a decimal with 2 places, e.g. 1234.50');
export type Money = z.infer<typeof Money>;

/** ISO 4217 code, e.g. "USD". */
export const CurrencyCode = z.string().regex(/^[A-Z]{3}$/, 'Expected a 3-letter ISO 4217 code');
export type CurrencyCode = z.infer<typeof CurrencyCode>;

export const InvoiceLine = z.object({
  date: z.iso.date(),
  supplierName: z.string().trim().min(1).max(200),
  description: z.string().trim().min(1).max(500),
  /** null when the line has no category. */
  category: Category.nullable(),
  quantity: z.number().int().positive(),
  unitPrice: Money,
  /** quantity × unitPrice */
  amount: Money,
  currency: CurrencyCode,
  businessUnit: z.string().trim().min(1).max(100),
});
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
