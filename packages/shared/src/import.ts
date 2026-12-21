import { z } from 'zod';
import {
  amountRefinement,
  INVOICE_CSV_COLUMNS,
  InvoiceLineFields as F,
  type InvoiceLine,
  type Money,
} from './invoice-line';

export type InvoiceCsvColumn = (typeof INVOICE_CSV_COLUMNS)[number][0];

/** Columns an import file must have, in any order. Extra columns are ignored. */
export const CSV_REQUIRED_COLUMNS: readonly InvoiceCsvColumn[] = INVOICE_CSV_COLUMNS.map(([column]) => column);

/** At most this many row errors are returned for one import. */
export const MAX_IMPORT_ERRORS = 100;

/** Whole numbers only; anything else becomes NaN so the quantity rule reports it. */
const csvQuantity = z
  .string()
  .trim()
  .transform((s, ctx) => {
    if (s === '') {
      ctx.addIssue({ code: 'custom', message: 'Required' });
      return z.NEVER;
    }
    return /^[+-]?\d+(\.\d+)?$/.test(s) ? Number(s) : Number.NaN;
  })
  .pipe(F.quantity);

/** An empty field means the line has no category. */
const csvCategory = z
  .string()
  .trim()
  .transform((s) => (s === '' ? null : s))
  .pipe(F.category);

const csvShape = {
  date: F.date,
  supplier_name: F.supplierName,
  description: F.description,
  category: csvCategory,
  quantity: csvQuantity,
  unit_price: F.unitPrice,
  amount: F.amount,
  currency: F.currency,
  business_unit: F.businessUnit,
} satisfies Record<InvoiceCsvColumn, z.ZodType>;

/**
 * One CSV record (header name → raw string) turned into an InvoiceLine. Issue paths are
 * CSV column names, so errors point at what the user sees in the file.
 */
export const InvoiceLineCsvRecord = z
  .object(csvShape)
  .refine(...amountRefinement((r: { quantity: number; unit_price: Money; amount: Money }) => [r.quantity, r.unit_price, r.amount]))
  .transform(
    (r): InvoiceLine =>
      Object.fromEntries(INVOICE_CSV_COLUMNS.map(([column, field]) => [field, r[column]])) as InvoiceLine,
  );

export const ImportRowError = z.object({
  /** Spreadsheet row number: the header is row 1, the first data row is row 2. */
  row: z.number().int().min(2),
  /** CSV column name, or "" when the problem isn't tied to one column. */
  column: z.string(),
  message: z.string(),
});
export type ImportRowError = z.infer<typeof ImportRowError>;

export const ImportResult = z.object({
  /** null when no row was valid, so nothing was imported and the existing data was kept. */
  importId: z.number().int().positive().nullable(),
  imported: z.number().int().nonnegative(),
  rejected: z.number().int().nonnegative(),
  /** At most MAX_IMPORT_ERRORS entries. */
  errors: z.array(ImportRowError).max(MAX_IMPORT_ERRORS),
  errorsTruncated: z.boolean(),
});
export type ImportResult = z.infer<typeof ImportResult>;

/** Body of a 4xx reply when the whole file is refused (wrong type, missing columns, bad CSV). */
export const ApiError = z.object({ message: z.string() });
export type ApiError = z.infer<typeof ApiError>;
