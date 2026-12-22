import {
  ApiError,
  centsToMoney,
  moneyToCents,
  Overview,
  TOP_SUPPLIERS,
  type InvoiceLine,
} from '@spend-lens/shared';
import { generateInvoiceLines } from '@spend-lens/seed';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { buildApp } from '../app';
import { replaceImport } from '../imports/store';
import { useTestDb } from '../test/db';

const db = useTestDb();
const app = buildApp({ db });
beforeAll(() => app.ready());
afterAll(() => app.close());

/** The same 200 lines the e2e fixture holds (all USD), loaded through the import code. */
const LINES = generateInvoiceLines({ seed: 42, count: 200 });
const load = (lines: InvoiceLine[]) => replaceImport(db, { filename: 'test.csv', lines, rejected: 0 });

async function getOverview(qs = '') {
  const res = await app.inject({ method: 'GET', url: `/overview${qs ? `?${qs}` : ''}` });
  expect(res.statusCode, res.body).toBe(200);
  return Overview.parse(res.json());
}

/**
 * The independent SQL check: hand-written SQL, separate from the Drizzle query under test.
 * Text order follows the database collation, as the route's does.
 */
async function sqlCheck(currency: string) {
  const rows = <T>(query: ReturnType<typeof sql>) => db.execute(query) as unknown as Promise<T[]>;
  const [totals] = await rows<{ amount: string; lines: number; suppliers: number; from: string; to: string }>(sql`
    select sum(amount)::text as amount, count(*)::int as lines, count(distinct supplier_name)::int as suppliers,
           min(date)::text as "from", max(date)::text as "to"
    from invoice_lines where currency = ${currency}`);
  const byCategory = await rows<{ category: string | null; amount: string; lines: number }>(sql`
    select category, sum(amount)::text as amount, count(*)::int as lines
    from invoice_lines where currency = ${currency}
    group by category order by sum(amount) desc, category asc nulls last`);
  const topSuppliers = await rows<{ supplier: string; amount: string; lines: number }>(sql`
    select supplier_name as supplier, sum(amount)::text as amount, count(*)::int as lines
    from invoice_lines where currency = ${currency}
    group by supplier_name order by sum(amount) desc, supplier_name asc limit 10`);
  return { totals, byCategory, topSuppliers };
}

/** A second independent check, in JS over the lines themselves, with exact BigInt cents. */
function jsSums(lines: InvoiceLine[], key: (l: InvoiceLine) => string | null) {
  const sums = new Map<string | null, { cents: bigint; lines: number }>();
  for (const line of lines) {
    const k = key(line);
    const s = sums.get(k) ?? { cents: 0n, lines: 0 };
    sums.set(k, { cents: s.cents + moneyToCents(line.amount), lines: s.lines + 1 });
  }
  return new Map([...sums].map(([k, s]) => [k, { amount: centsToMoney(s.cents), lines: s.lines }]));
}

const asMap = <K extends string>(rows: ({ [P in K]: string | null } & { amount: string; lines: number })[], k: K) =>
  new Map(rows.map((r) => [r[k], { amount: r.amount, lines: r.lines }]));

const byAmountDesc = (a: { amount: string }, b: { amount: string }) => {
  const d = moneyToCents(b.amount) - moneyToCents(a.amount);
  return d > 0n ? 1 : d < 0n ? -1 : 0;
};

describe('GET /overview', () => {
  describe('numbers match a SQL check (200 seed lines)', () => {
    beforeEach(() => load(LINES));

    it('totals', async () => {
      const overview = await getOverview();
      const check = await sqlCheck('USD');
      expect(overview.currency).toBe('USD');
      expect(overview.totals).toEqual(check.totals);

      const cents = LINES.reduce((sum, l) => sum + moneyToCents(l.amount), 0n);
      expect(overview.totals).toEqual({
        amount: centsToMoney(cents),
        lines: 200,
        suppliers: new Set(LINES.map((l) => l.supplierName)).size,
        from: LINES.map((l) => l.date).sort()[0],
        to: LINES.map((l) => l.date).sort().at(-1),
      });
      expect(overview.currencies).toEqual([{ currency: 'USD', amount: centsToMoney(cents), lines: 200 }]);
    });

    it('spend by category, largest first, with no category as null', async () => {
      const overview = await getOverview();
      expect(overview.byCategory).toEqual((await sqlCheck('USD')).byCategory);
      expect(asMap(overview.byCategory, 'category')).toEqual(jsSums(LINES, (l) => l.category));
      expect(overview.byCategory.some((c) => c.category === null)).toBe(true);
      expect([...overview.byCategory].sort(byAmountDesc)).toEqual(overview.byCategory);
    });

    it(`top ${TOP_SUPPLIERS} suppliers, largest first, by exact name`, async () => {
      const overview = await getOverview();
      expect(overview.topSuppliers).toEqual((await sqlCheck('USD')).topSuppliers);
      expect(overview.topSuppliers).toHaveLength(TOP_SUPPLIERS);

      const all = jsSums(LINES, (l) => l.supplierName);
      for (const s of overview.topSuppliers) expect(all.get(s.supplier)).toEqual({ amount: s.amount, lines: s.lines });
      // Nobody left out spent more than the 10th.
      const tenth = overview.topSuppliers.at(-1)!;
      const shown = new Set(overview.topSuppliers.map((s) => s.supplier));
      for (const [name, s] of all) if (!shown.has(name!)) expect(byAmountDesc(s, tenth)).toBeGreaterThanOrEqual(0);
    });

    it('returns money as strings with exactly 2 places', async () => {
      const overview = await getOverview();
      const amounts = [overview.totals, ...overview.byCategory, ...overview.topSuppliers].map((r) => r.amount);
      for (const a of amounts) expect(a).toMatch(/^\d+\.\d{2}$/);
    });
  });

  describe('order and ties', () => {
    const line = (over: Partial<InvoiceLine>): InvoiceLine => ({
      date: '2026-01-01',
      supplierName: 'S',
      description: 'd',
      category: null,
      quantity: 1,
      unitPrice: '10.00',
      amount: '10.00',
      currency: 'USD',
      businessUnit: 'IT',
      ...over,
    });

    it('breaks equal amounts by name, Uncategorized after named categories', async () => {
      await load([
        line({ supplierName: 'Zeta', category: null }),
        line({ supplierName: 'Alpha', category: 'Travel' }),
        line({ supplierName: 'Mid', category: 'Marketing' }),
      ]);
      const overview = await getOverview();
      expect(overview.byCategory.map((c) => c.category)).toEqual(['Marketing', 'Travel', null]);
      expect(overview.topSuppliers.map((s) => s.supplier)).toEqual(['Alpha', 'Mid', 'Zeta']);
    });

    it(`shows at most ${TOP_SUPPLIERS} suppliers`, async () => {
      await load(Array.from({ length: 15 }, (_, i) => line({ supplierName: `Supplier ${String(i).padStart(2, '0')}` })));
      const overview = await getOverview();
      expect(overview.topSuppliers).toHaveLength(TOP_SUPPLIERS);
      expect(overview.totals.suppliers).toBe(15);
    });
  });

  describe('currencies', () => {
    /** The 200 lines plus 3 in EUR and 1 in MAD. */
    const mixed = [
      ...LINES,
      { ...LINES[0]!, currency: 'EUR', amount: '30.00', unitPrice: '30.00', quantity: 1, supplierName: 'Euro A' },
      { ...LINES[1]!, currency: 'EUR', amount: '20.00', unitPrice: '10.00', quantity: 2, supplierName: 'Euro B' },
      { ...LINES[2]!, currency: 'EUR', amount: '5.00', unitPrice: '5.00', quantity: 1, supplierName: 'Euro A' },
      { ...LINES[3]!, currency: 'MAD', amount: '999.00', unitPrice: '999.00', quantity: 1, supplierName: 'Dirham Co' },
    ];
    beforeEach(() => load(mixed));

    it('lists every currency, largest first, and defaults to the largest', async () => {
      const overview = await getOverview();
      expect(overview.currencies.map((c) => c.currency)).toEqual(['USD', 'MAD', 'EUR']);
      expect(overview.currency).toBe('USD');
    });

    it('never adds amounts in different currencies together', async () => {
      const usd = await getOverview();
      expect(usd.totals).toEqual((await sqlCheck('USD')).totals);
      expect(usd.totals.lines).toBe(200);
      expect(usd.topSuppliers.map((s) => s.supplier)).not.toContain('Dirham Co');

      const eur = await getOverview('currency=EUR');
      expect(eur.currency).toBe('EUR');
      expect(eur.totals).toMatchObject({ amount: '55.00', lines: 3, suppliers: 2 });
      expect(eur.totals).toEqual((await sqlCheck('EUR')).totals);
      expect(eur.topSuppliers).toEqual([
        { supplier: 'Euro A', amount: '35.00', lines: 2 },
        { supplier: 'Euro B', amount: '20.00', lines: 1 },
      ]);
      expect(eur.currencies).toEqual(usd.currencies);
    });

    it('returns empty sections, not an error, for a currency with no lines', async () => {
      const overview = await getOverview('currency=JPY');
      expect(overview).toMatchObject({
        currency: 'JPY',
        totals: { amount: '0.00', lines: 0, suppliers: 0, from: null, to: null },
        byCategory: [],
        topSuppliers: [],
      });
      expect(overview.currencies).toHaveLength(3);
    });
  });

  it('returns the empty overview when nothing is imported', async () => {
    expect(await getOverview()).toEqual({
      currency: null,
      currencies: [],
      totals: { amount: '0.00', lines: 0, suppliers: 0, from: null, to: null },
      byCategory: [],
      topSuppliers: [],
    });
  });

  describe('validation', () => {
    it.each(['usd', 'US', 'EURO', '123'])('refuses currency=%s with a 400 naming the parameter', async (currency) => {
      const res = await app.inject({ method: 'GET', url: `/overview?currency=${currency}` });
      expect(res.statusCode).toBe(400);
      expect(ApiError.parse(res.json()).message).toMatch(/^currency: /);
    });

    it('ignores unknown parameters', async () => {
      await load(LINES);
      expect((await getOverview('utm_source=newsletter')).totals.lines).toBe(200);
    });
  });

  it('answers on 20,000 lines in under 300 ms', async () => {
    await load(generateInvoiceLines({ seed: 42, count: 20_000 }));
    await getOverview(); // warm-up
    const times: number[] = [];
    for (let i = 0; i < 5; i++) {
      const started = performance.now();
      const overview = await getOverview();
      times.push(performance.now() - started);
      expect(overview.totals.lines).toBe(20_000);
    }
    const worst = Math.max(...times);
    console.info(`overview on 20,000 lines: worst of 5 = ${worst.toFixed(1)} ms`);
    expect(worst).toBeLessThan(300);
  }, 30_000);
});
