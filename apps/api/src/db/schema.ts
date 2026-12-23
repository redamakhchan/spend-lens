import { CLASSIFIER_KINDS } from '@spend-lens/shared';
import { sql } from 'drizzle-orm';
import { char, check, date, index, integer, numeric, pgTable, primaryKey, text, timestamp } from 'drizzle-orm/pg-core';

/** One row per import. Imports replace each other, so this holds only the latest. */
export const imports = pgTable('imports', {
  id: integer().primaryKey().generatedAlwaysAsIdentity(),
  filename: text().notNull(),
  createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  imported: integer().notNull(),
  rejected: integer().notNull(),
});

/**
 * Column sizes match the shared Zod limits (Money: up to 12 digits before the point;
 * quantity up to 1,000,000), so a row that passes validation always fits.
 * Money columns come back as strings ("1234.50"): no floats anywhere.
 */
export const invoiceLines = pgTable(
  'invoice_lines',
  {
  id: integer().primaryKey().generatedAlwaysAsIdentity(),
  importId: integer()
    .notNull()
    .references(() => imports.id, { onDelete: 'cascade' }),
  date: date({ mode: 'string' }).notNull(),
  supplierName: text().notNull(),
  description: text().notNull(),
  category: text(),
  quantity: integer().notNull(),
  unitPrice: numeric({ precision: 14, scale: 2 }).notNull(),
  amount: numeric({ precision: 14, scale: 2 }).notNull(),
  currency: char({ length: 3 }).notNull(),
  businessUnit: text().notNull(),
  },
  // Measured at 20,000 and 500,000 lines (SL-9; `pnpm --filter @spend-lens/api bench`). Totals over
  // a whole currency or year (overview, savings, supplier groups) read every line: no index helps them.
  // Each index is checked against its queries in indexes.test.ts.
  (t) => [
    // The spend table's default sort (newest first, read backwards), its paging and date filters.
    index('invoice_lines_date_id_idx').on(t.date, t.id),
    // Uncategorized lines only (small): the categorize run, list and counts, Accept, the "none" filter.
    index('invoice_lines_uncategorized_description_idx').on(t.description).where(sql`${t.category} is null`),
    // The supplier "contains" filter (ilike '%…%'), for 3 characters or more. Needs pg_trgm (0003).
    index('invoice_lines_supplier_name_trgm_idx').using('gin', t.supplierName.op('gin_trgm_ops')),
  ],
);

/**
 * One row per supplier merge that has not been undone. A merge rewrites supplier_name on its
 * lines; undoing it puts each line's previous name back and deletes the row. Imports replace
 * all data, so they empty this table too.
 */
export const supplierMerges = pgTable('supplier_merges', {
  id: integer().primaryKey().generatedAlwaysAsIdentity(),
  intoName: text().notNull(),
  createdAt: timestamp({ withTimezone: true, mode: 'string' }).notNull().defaultNow(),
});

/** Each line a merge rewrote, with the name it had before: what undo restores. */
export const supplierMergeLines = pgTable(
  'supplier_merge_lines',
  {
    mergeId: integer()
      .notNull()
      .references(() => supplierMerges.id, { onDelete: 'cascade' }),
    lineId: integer()
      .notNull()
      .references(() => invoiceLines.id, { onDelete: 'cascade' }),
    previousName: text().notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.mergeId, t.lineId] }),
    // Undo asks "has a later merge touched any of these lines?": looked up by line.
    index().on(t.lineId),
  ],
);

/** Suggestion states: accept sets the category on the lines, reject just records the "no". */
export const SUGGESTION_STATUSES = ['pending', 'accepted', 'rejected'] as const;

const inList = (values: readonly string[]) => sql.raw(values.map((v) => `'${v}'`).join(', '));

/**
 * One suggested category per uncategorized description (lines with the same description get
 * the same suggestion). A run adds rows only for descriptions that have none, so a rejected
 * suggestion is not suggested again. Imports replace all data, so they empty this table too.
 */
export const categorySuggestions = pgTable(
  'category_suggestions',
  {
    id: integer().primaryKey().generatedAlwaysAsIdentity(),
    description: text().notNull().unique(),
    category: text().notNull(),
    confidence: numeric({ precision: 3, scale: 2 }).notNull(),
    source: text().notNull(),
    status: text().notNull().default('pending'),
    createdAt: timestamp({ withTimezone: true, mode: 'string' }).notNull().defaultNow(),
  },
  (t) => [
    check('category_suggestions_confidence_check', sql`${t.confidence} between 0 and 1`),
    check('category_suggestions_source_check', sql`${t.source} in (${inList(CLASSIFIER_KINDS)})`),
    check('category_suggestions_status_check', sql`${t.status} in (${inList(SUGGESTION_STATUSES)})`),
  ],
);
