import {
  ApiError,
  moneyToCents,
  PAGE_SIZE,
  SORT_COLUMNS,
  SpendPage,
  toSpendSearch,
  DEFAULT_SPEND_QUERY,
  type InvoiceLine,
  type SortColumn,
  type SpendQuery,
} from '@spend-lens/shared';
import { generateInvoiceLines } from '@spend-lens/seed';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { buildApp } from '../app';
import { replaceImport } from '../imports/store';
import { useTestDb } from '../test/db';
import { escapeLike } from './query';

const db = useTestDb();
const app = buildApp({ db });
beforeAll(() => app.ready());
afterAll(() => app.close());

/** The same 200 lines the e2e fixture holds, loaded through the import code. */
const LINES = generateInvoiceLines({ seed: 42, count: 200 });
beforeEach(() => replaceImport(db, { filename: 'seed-200.csv', lines: LINES, rejected: 0 }));

async function get(query: Partial<SpendQuery> | string) {
  const qs = typeof query === 'string' ? query : toSpendSearch({ ...DEFAULT_SPEND_QUERY, ...query }).toString();
  return app.inject({ method: 'GET', url: `/invoice-lines${qs ? `?${qs}` : ''}` });
}

async function getPage(query: Partial<SpendQuery> | string = {}) {
  const res = await get(query);
  expect(res.statusCode, res.body).toBe(200);
  return SpendPage.parse(res.json());
}

/** Every page for a query, in order. */
async function allRows(query: Partial<SpendQuery> = {}) {
  const first = await getPage({ ...query, page: 1 });
  const rows = [...first.rows];
  for (let page = 2; page <= Math.ceil(first.total / PAGE_SIZE); page++) rows.push(...(await getPage({ ...query, page })).rows);
  return rows;
}

const withoutId = ({ id: _id, ...line }: { id: number } & InvoiceLine) => line;

describe('GET /invoice-lines', () => {
  describe('paging', () => {
    it('returns the first 50 lines and the total by default', async () => {
      const page = await getPage();
      expect(page).toMatchObject({ page: 1, pageSize: 50, total: 200 });
      expect(page.rows).toHaveLength(50);
    });

    it('returns a partly full last page and an empty page past the end', async () => {
      expect((await getPage({ category: 'IT Hardware', page: 1 })).rows).toHaveLength(
        LINES.filter((l) => l.category === 'IT Hardware').length,
      );
      const past = await getPage({ page: 5 });
      expect(past).toMatchObject({ page: 5, total: 200, rows: [] });
    });

    it('covers every line exactly once across pages', async () => {
      const rows = await allRows();
      expect(rows).toHaveLength(200);
      expect(new Set(rows.map((r) => r.id)).size).toBe(200);
      expect(rows.map(withoutId).sort(byJson)).toEqual([...LINES].sort(byJson));
    });

    it('returns rows with exact values, money as strings', async () => {
      const [row] = (await getPage({ sort: 'amount', dir: 'desc' })).rows;
      const max = [...LINES].sort((a, b) => Number(moneyToCents(b.amount) - moneyToCents(a.amount)))[0]!;
      expect(withoutId(row!)).toEqual(max);
      expect(typeof row!.amount).toBe('string');
    });
  });

  describe('sorting', () => {
    const numericKey: Partial<Record<SortColumn, (l: InvoiceLine) => bigint | number | string>> = {
      date: (l) => l.date,
      quantity: (l) => l.quantity,
      unitPrice: (l) => moneyToCents(l.unitPrice),
      amount: (l) => moneyToCents(l.amount),
    };
    const column: Record<SortColumn, string> = {
      date: 'date',
      supplierName: 'supplier_name',
      description: 'description',
      category: 'category',
      quantity: 'quantity',
      unitPrice: 'unit_price',
      amount: 'amount',
      currency: 'currency',
      businessUnit: 'business_unit',
    };

    describe.each(SORT_COLUMNS.flatMap((sort) => (['asc', 'desc'] as const).map((dir) => ({ sort, dir }))))(
      '$sort $dir',
      ({ sort, dir }) => {
        it('orders every page, with id breaking ties', async () => {
          const ids = (await allRows({ sort, dir })).map((r) => r.id);

          // Text follows the database collation, so the expected order comes from a separate,
          // hand-written SQL query. Dates and numbers are also checked in JavaScript below.
          const expected = await db.execute<{ id: number }>(
            sql.raw(
              `select id from invoice_lines order by ${column[sort]} ${dir} nulls last, id ${dir}`,
            ),
          );
          expect(ids).toEqual(expected.map((r) => r.id));
        });

        const key = numericKey[sort];
        if (key) {
          it('matches the same lines sorted in JavaScript', async () => {
            const rows = await allRows({ sort, dir });
            const sign = dir === 'asc' ? 1 : -1;
            const sorted = [...rows].sort((a, b) => {
              const [x, y] = [key(a), key(b)];
              return x < y ? -sign : x > y ? sign : sign * (a.id - b.id);
            });
            expect(rows.map((r) => r.id)).toEqual(sorted.map((r) => r.id));
          });
        }
      },
    );

    it('puts lines without a category last in both directions', async () => {
      for (const dir of ['asc', 'desc'] as const) {
        const rows = await allRows({ sort: 'category', dir });
        const firstNull = rows.findIndex((r) => r.category === null);
        expect(firstNull).toBeGreaterThan(0);
        expect(rows.slice(firstNull).every((r) => r.category === null)).toBe(true);
      }
    });
  });

  describe('filters', () => {
    const count = (predicate: (l: InvoiceLine) => boolean) => LINES.filter(predicate).length;
    const cents = (m: string) => moneyToCents(m);

    it('supplier: contains, ignoring case', async () => {
      const rows = await allRows({ supplier: 'VeRtEx' });
      expect(rows.length).toBe(count((l) => l.supplierName.toLowerCase().includes('vertex')));
      expect(rows.length).toBeGreaterThan(0);
      expect(rows.every((r) => /vertex/i.test(r.supplierName))).toBe(true);
    });

    it('supplier: %, _ and \\ match themselves, not as wildcards', async () => {
      expect((await getPage({ supplier: '%' })).total).toBe(0);
      expect((await getPage({ supplier: '_' })).total).toBe(0);
      expect((await getPage({ supplier: '\\' })).total).toBe(0);
      expect(escapeLike('100%_a\\b')).toBe('100\\%\\_a\\\\b');
    });

    it('supplier: matches text with punctuation literally', async () => {
      const name = LINES.find((l) => l.supplierName.includes('&'))!.supplierName;
      const rows = await allRows({ supplier: name });
      expect(rows.length).toBe(count((l) => l.supplierName.includes(name)));
    });

    it('category', async () => {
      const rows = await allRows({ category: 'IT Hardware' });
      expect(rows.length).toBe(count((l) => l.category === 'IT Hardware'));
      expect(rows.every((r) => r.category === 'IT Hardware')).toBe(true);
    });

    it('category none: lines without a category', async () => {
      const rows = await allRows({ category: 'none' });
      expect(rows.length).toBe(count((l) => l.category === null));
      expect(rows.length).toBeGreaterThan(0);
      expect(rows.every((r) => r.category === null)).toBe(true);
    });

    it.each([
      [{ from: '2026-03-01' }, (l: InvoiceLine) => l.date >= '2026-03-01'],
      [{ to: '2026-03-31' }, (l: InvoiceLine) => l.date <= '2026-03-31'],
      [{ from: '2026-03-01', to: '2026-03-31' }, (l: InvoiceLine) => l.date >= '2026-03-01' && l.date <= '2026-03-31'],
    ])('date range %o, both ends inclusive', async (query, predicate) => {
      expect((await getPage(query)).total).toBe(count(predicate));
    });

    it('date range: a one-day range includes that day', async () => {
      const day = LINES[0]!.date;
      expect((await getPage({ from: day, to: day })).total).toBe(count((l) => l.date === day));
    });

    it.each([
      [{ min: '1000.00' }, (l: InvoiceLine) => cents(l.amount) >= 100000n],
      [{ max: '5000.00' }, (l: InvoiceLine) => cents(l.amount) <= 500000n],
      [{ min: '1000.00', max: '5000.00' }, (l: InvoiceLine) => cents(l.amount) >= 100000n && cents(l.amount) <= 500000n],
    ])('amount range %o, compared as amounts', async (query, predicate) => {
      expect((await getPage(query)).total).toBe(count(predicate));
    });

    it('amount range: an exact amount includes it', async () => {
      const amount = LINES[0]!.amount;
      expect((await getPage({ min: amount, max: amount })).total).toBe(count((l) => l.amount === amount));
    });

    it('combines filters, then sorts and pages the result', async () => {
      const query = { category: 'IT Hardware', min: '100.00', sort: 'amount', dir: 'desc' } as const;
      const rows = await allRows(query);
      const expected = LINES.filter((l) => l.category === 'IT Hardware' && cents(l.amount) >= 10000n);
      expect(rows.length).toBe(expected.length);
      expect(rows.map((r) => cents(r.amount))).toEqual(
        [...rows.map((r) => cents(r.amount))].sort((a, b) => (a < b ? 1 : a > b ? -1 : 0)),
      );
    });

    it('returns total 0 and no rows when nothing matches', async () => {
      expect(await getPage({ supplier: 'zzz-no-such-supplier' })).toMatchObject({ total: 0, rows: [] });
    });

    it('returns total 0 when nothing has been imported', async () => {
      await db.execute(sql`truncate table invoice_lines, imports cascade`);
      expect(await getPage()).toMatchObject({ total: 0, rows: [] });
    });
  });

  describe('400 for a bad query, naming the parameter', () => {
    it.each([
      ['page=0', /^page: /],
      ['page=abc', /^page: /],
      ['sort=id', /^sort: Expected one of/],
      ['dir=up', /^dir: /],
      ['category=Snacks', /^category: /],
      ['from=2026-02-30', /^from: /],
      ['min=-1', /^min: /],
      ['from=2026-04-01&to=2026-03-01', /^to: "from" must not be after "to"$/],
      ['min=500&max=1', /^max: "min" must not be above "max"$/],
      ['min=abc&max=10', /^min: /],
      ['page=1&page=2', /^page: /],
    ])('%s', async (qs, message) => {
      const res = await get(qs);
      expect(res.statusCode).toBe(400);
      expect(ApiError.parse(res.json()).message).toMatch(message);
    });

    it('ignores unknown parameters', async () => {
      expect((await getPage('utm_source=newsletter')).total).toBe(200);
    });
  });

  it('answers the slowest query on 20,000 lines in under 300 ms', async () => {
    await replaceImport(db, { filename: 'seed-20000.csv', lines: generateInvoiceLines({ seed: 42, count: 20_000 }), rejected: 0 });
    // Broad text filter, text sort, last page: the most work per request.
    const slowest = { supplier: 'a', sort: 'description', dir: 'asc' } as const;
    const { total } = await getPage(slowest);
    const lastPage = Math.ceil(total / PAGE_SIZE);
    expect(total).toBeGreaterThan(5_000);

    await getPage({ ...slowest, page: lastPage }); // warm-up
    const times: number[] = [];
    for (let i = 0; i < 5; i++) {
      const started = performance.now();
      await getPage({ ...slowest, page: lastPage });
      times.push(performance.now() - started);
    }
    const worst = Math.max(...times);
    console.info(`slowest query on 20,000 lines (${total} match): worst of 5 = ${worst.toFixed(1)} ms`);
    expect(worst).toBeLessThan(300);
  }, 30_000);
});

function byJson(a: unknown, b: unknown) {
  const [x, y] = [JSON.stringify(a), JSON.stringify(b)];
  return x < y ? -1 : x > y ? 1 : 0;
}
