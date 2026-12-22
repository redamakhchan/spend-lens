import { char, date, index, integer, numeric, pgTable, primaryKey, text, timestamp } from 'drizzle-orm/pg-core';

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
export const invoiceLines = pgTable('invoice_lines', {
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
});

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
