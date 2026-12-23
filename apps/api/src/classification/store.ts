import {
  type CategoryGuess,
  type CategorySuggestion,
  type CategorySuggestions,
  Category,
  type ClassifierInfo,
  type ClassifierKind,
  PAGE_SIZE,
  type SuggestionAccepted,
  type SuggestionRejected,
} from '@spend-lens/shared';
import { and, eq, isNull, sql, type SQL } from 'drizzle-orm';
import type { Db } from '../db/client';
import { categorySuggestions, invoiceLines } from '../db/schema';
import type { ClassifyItem } from './classifier';

type Tx = Parameters<Parameters<Db['transaction']>[0]>[0];

const rows = <T>(tx: Db | Tx, query: SQL) => tx.execute(query) as unknown as Promise<T[]>;

/** A refusal the route turns into an HTTP status with a message. */
export class SuggestionError extends Error {
  constructor(
    readonly status: 404 | 409,
    message: string,
  ) {
    super(message);
  }
}

/**
 * Spend is compared per currency (no exchange rates): a description's size is its largest
 * single-currency amount. The seed and the fixture are all USD.
 */
const perCurrency = sql`per_currency as (
  select description, currency, sum(amount) as amount, count(*)::int as lines
  from invoice_lines where category is null group by description, currency)`;

/**
 * Uncategorized descriptions that have no suggestion yet (pending, accepted or rejected), largest
 * spend first, each with its supplier names (the classifier sends the first few as context).
 */
export const UNSUGGESTED_QUERY = sql`with ${perCurrency},
        todo as (
          select description, max(amount) as amount from per_currency
          where not exists (select 1 from category_suggestions s where s.description = per_currency.description)
          group by description),
        suppliers as (
          select l.description, array_agg(distinct l.supplier_name order by l.supplier_name) as suppliers
          from invoice_lines l join todo on todo.description = l.description
          where l.category is null
          group by l.description)
        select todo.description, suppliers.suppliers
        from todo join suppliers on suppliers.description = todo.description
        order by todo.amount desc, todo.description asc`;

export async function findUnsuggested(db: Db): Promise<ClassifyItem[]> {
  return rows<ClassifyItem>(db, UNSUGGESTED_QUERY);
}

/**
 * Saves one batch's guesses as pending suggestions (no guess: no row). A description that got a
 * suggestion meanwhile (two runs at once) keeps the first. Returns how many rows were added.
 */
export async function saveSuggestions(
  db: Db,
  source: ClassifierKind,
  items: readonly ClassifyItem[],
  guesses: readonly (CategoryGuess | null)[],
): Promise<number> {
  const values = items.flatMap((item, i) => {
    const guess = guesses[i];
    return guess ? [{ description: item.description, category: guess.category, confidence: guess.confidence.toFixed(2), source }] : [];
  });
  if (values.length === 0) return 0;
  const added = await db
    .insert(categorySuggestions)
    .values(values)
    .onConflictDoNothing({ target: categorySuggestions.description })
    .returning({ id: categorySuggestions.id });
  return added.length;
}

/**
 * Whether anything is imported, and what is left to categorize. Only the uncategorized lines are
 * read (the partial index), not the whole table.
 */
export const COUNTS_QUERY = sql`select exists (select 1 from invoice_lines) as "anyLines",
         count(*)::int as lines, count(distinct description)::int as descriptions
  from invoice_lines where category is null`;

/** The lines an accepted suggestion changes: this exact description, no category yet. */
export const uncategorizedWith = (description: string) =>
  and(eq(invoiceLines.description, description), isNull(invoiceLines.category));

const SNAPSHOT = { isolationLevel: 'repeatable read', accessMode: 'read only' } as const;

/** Pending suggestions for descriptions that still have uncategorized lines, largest spend first. */
export async function findSuggestions(db: Db, page: number, classifier: ClassifierInfo): Promise<CategorySuggestions> {
  return db.transaction(async (tx) => {
    const [counts] = await rows<{ anyLines: boolean; lines: number; descriptions: number }>(tx, COUNTS_QUERY);
    const pending = sql`pending as (
      select s.id, s.description, s.category, s.confidence::float8 as confidence, s.source,
             p.currency, p.amount, p.lines
      from category_suggestions s join per_currency p on p.description = s.description
      where s.status = 'pending')`;
    const [total] = await rows<{ n: number }>(tx, sql`with ${perCurrency}, ${pending} select count(distinct id)::int as n from pending`);
    const pageRows = await rows<CategorySuggestion>(
      tx,
      sql`with ${perCurrency}, ${pending}
          select id, description, category, confidence, source, sum(lines)::int as lines,
                 json_agg(json_build_object('currency', currency, 'amount', round(amount, 2)::text)
                          order by amount desc, currency asc) as amounts
          from pending
          group by id, description, category, confidence, source
          order by max(amount) desc, description asc, id asc
          limit ${PAGE_SIZE} offset ${(page - 1) * PAGE_SIZE}`,
    );
    return {
      classifier,
      nothingImported: !counts!.anyLines,
      uncategorized: { lines: counts!.lines, descriptions: counts!.descriptions },
      total: total!.n,
      page,
      rows: pageRows,
    };
  }, SNAPSHOT);
}

/** Locks a suggestion for a decision: 404 when unknown, 409 when already decided. */
async function pendingSuggestion(tx: Tx, id: number) {
  const [row] = await tx.select().from(categorySuggestions).where(eq(categorySuggestions.id, id)).for('update');
  if (!row) throw new SuggestionError(404, `No suggestion ${id}`);
  if (row.status !== 'pending') throw new SuggestionError(409, `This suggestion was already ${row.status}`);
  return { ...row, category: Category.parse(row.category) };
}

/**
 * Sets the category on every line with this exact description that has none (a category set
 * another way is kept), and marks the suggestion accepted. One transaction.
 */
export async function acceptSuggestion(db: Db, id: number): Promise<SuggestionAccepted> {
  return db.transaction(async (tx) => {
    const s = await pendingSuggestion(tx, id);
    const changed = await tx
      .update(invoiceLines)
      .set({ category: s.category })
      .where(uncategorizedWith(s.description))
      .returning({ id: invoiceLines.id });
    await tx.update(categorySuggestions).set({ status: 'accepted' }).where(eq(categorySuggestions.id, id));
    return { description: s.description, category: s.category, lines: changed.length };
  });
}

/** Marks the suggestion rejected: that description isn't suggested again until the next import. */
export async function rejectSuggestion(db: Db, id: number): Promise<SuggestionRejected> {
  return db.transaction(async (tx) => {
    const s = await pendingSuggestion(tx, id);
    await tx.update(categorySuggestions).set({ status: 'rejected' }).where(eq(categorySuggestions.id, id));
    return { description: s.description, category: s.category };
  });
}
