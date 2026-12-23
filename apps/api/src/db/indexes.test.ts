import { DEFAULT_SPEND_QUERY, PAGE_SIZE, type SpendQuery, UNCATEGORIZED } from '@spend-lens/shared';
import { eq, type SQL, sql } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import { COUNTS_QUERY, UNSUGGESTED_QUERY, uncategorizedWith } from '../classification/store';
import { spendFilters, spendOrder } from '../spend/query';
import { useTestDb } from '../test/db';
import { invoiceLines } from './schema';

/*
 * Each index is checked against the query it was added for, built by the same code as the
 * route. Plans are chosen by estimated cost, which depends on table statistics (a fresh test
 * database and one that once held 20,000 lines plan differently), so the test doesn't ask
 * "would Postgres pick this index?" but "is there a plan that uses it?": sequential scans and
 * sorts are turned off, and Postgres only falls back to them when no other plan exists. A change
 * to a query that stops it matching its index (like `nulls last` on a column that can't be
 * empty) fails here.
 * Measured gains: docs in the SL-9 plan; `pnpm --filter @spend-lens/api bench` reproduces them.
 */

const db = useTestDb();

const INDEXES = {
  dateId: 'invoice_lines_date_id_idx',
  uncategorized: 'invoice_lines_uncategorized_description_idx',
  supplierTrgm: 'invoice_lines_supplier_name_trgm_idx',
} as const;

type PlanNode = { 'Node Type': string; 'Index Name'?: string; Plans?: PlanNode[] };

/**
 * The query's plan with sequential scans and sorts turned off: every node type, and every index used.
 * A query builder is passed as its SQL: embedded as is, Drizzle would wrap it in parentheses.
 */
async function plan(query: SQL | { getSQL(): SQL }): Promise<{ nodes: string[]; indexes: string[] }> {
  const statement = 'getSQL' in query ? query.getSQL() : query;
  return db.transaction(async (tx) => {
    await tx.execute(sql`set local enable_seqscan = off`);
    await tx.execute(sql`set local enable_sort = off`);
    const [row] = (await tx.execute(sql`explain (format json) ${statement}`)) as unknown as { 'QUERY PLAN': { Plan: PlanNode }[] }[];
    const nodes: string[] = [];
    const indexes: string[] = [];
    const walk = (node: PlanNode) => {
      nodes.push(node['Node Type']);
      if (node['Index Name']) indexes.push(node['Index Name']);
      node.Plans?.forEach(walk);
    };
    walk(row!['QUERY PLAN'][0]!.Plan);
    return { nodes, indexes };
  });
}

const indexesUsed = async (query: Parameters<typeof plan>[0]) => (await plan(query)).indexes;

/** The spend table's page query, as the route builds it. */
const spendPage = (over: Partial<SpendQuery>) => {
  const q: SpendQuery = { ...DEFAULT_SPEND_QUERY, ...over };
  return db
    .select({ id: invoiceLines.id })
    .from(invoiceLines)
    .where(spendFilters(q))
    .orderBy(...spendOrder(q))
    .limit(PAGE_SIZE)
    .offset((q.page - 1) * PAGE_SIZE);
};

describe('invoice_lines indexes are usable by their queries', () => {
  it('(control) the plan reader finds an index that exists: the primary key', async () => {
    const byId = db.select({ id: invoiceLines.id }).from(invoiceLines).where(eq(invoiceLines.id, 1));
    expect(await indexesUsed(byId)).toEqual(['invoice_lines_pkey']);
  });

  describe(`${INDEXES.dateId}: the spend table by date, read in index order (no sort step)`, () => {
    // Using the index isn't enough: Postgres can read all of it as a cheap full scan, then sort.
    // The page must come straight from the index order, so only 50 rows (plus the offset) are read.
    it.each([
      ['newest first (the default)', {}],
      ['oldest first', { dir: 'asc' as const }],
      ['a later page', { page: 7 }],
      ['a date range', { from: '2026-03-02', to: '2026-03-08' }],
    ])('%s', async (_name, over) => {
      const { nodes, indexes } = await plan(spendPage(over));
      expect(indexes).toContain(INDEXES.dateId);
      expect(nodes.filter((n) => n.includes('Sort'))).toEqual([]);
    });
  });

  describe(`${INDEXES.uncategorized}: uncategorized lines by description`, () => {
    it('the categorize run (descriptions without a suggestion, and their suppliers)', async () => {
      expect(await indexesUsed(UNSUGGESTED_QUERY)).toContain(INDEXES.uncategorized);
    });

    it("Accept's update", async () => {
      const update = db.update(invoiceLines).set({ category: 'Travel' }).where(uncategorizedWith('Train ticket'));
      expect(await indexesUsed(update)).toContain(INDEXES.uncategorized);
    });

    it('the categorize counts', async () => {
      expect(await indexesUsed(COUNTS_QUERY)).toContain(INDEXES.uncategorized);
    });

    it('the spend table filtered to uncategorized lines', async () => {
      expect(await indexesUsed(spendPage({ category: UNCATEGORIZED, sort: 'amount' }))).toContain(INDEXES.uncategorized);
    });
  });

  describe(`${INDEXES.supplierTrgm}: the supplier "contains" filter`, () => {
    it.each(['steelbridge', 'Metals', 'ab%c'])('%s', async (supplier) => {
      expect(await indexesUsed(spendPage({ supplier, sort: 'amount' }))).toContain(INDEXES.supplierTrgm);
    });
  });
});
