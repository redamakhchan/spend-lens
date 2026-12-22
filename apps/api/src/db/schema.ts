import { char, date, integer, numeric, pgTable, text, timestamp } from 'drizzle-orm/pg-core';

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
