import {
  ApiError,
  centsToMoney,
  moneyToCents,
  PAGE_SIZE,
  PriceDifferences,
  TailSpend,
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

/** The same 200 lines the e2e fixture holds (all USD, all 2026), loaded through the import code. */
const LINES = generateInvoiceLines({ seed: 42, count: 200 });
const load = (lines: InvoiceLine[]) => replaceImport(db, { filename: 'test.csv', lines, rejected: 0 });

async function get(path: string) {
  const res = await app.inject({ method: 'GET', url: path });
  expect(res.statusCode, res.body).toBe(200);
  return res.json();
}
const getTail = async (qs = '') => TailSpend.parse(await get(`/savings/tail${qs ? `?${qs}` : ''}`));
const getPrices = async (qs = '') => PriceDifferences.parse(await get(`/savings/prices${qs ? `?${qs}` : ''}`));

const line = (over: Partial<InvoiceLine>): InvoiceLine => {
  const quantity = over.quantity ?? 1;
  const unitPrice = over.unitPrice ?? '10.00';
  return {
    date: '2026-03-01',
    supplierName: 'S',
    description: 'd',
    category: null,
    businessUnit: 'IT',
    currency: 'USD',
    ...over,
    quantity,
    unitPrice,
    amount: over.amount ?? centsToMoney(moneyToCents(unitPrice) * BigInt(quantity)),
  };
};

const sumCents = (ls: InvoiceLine[], f: (l: InvoiceLine) => bigint) => ls.reduce((s, l) => s + f(l), 0n);
const group = <T>(xs: T[], key: (x: T) => string) => {
  const m = new Map<string, T[]>();
  for (const x of xs) m.set(key(x), [...(m.get(key(x)) ?? []), x]);
  return m;
};
const amountCents = (l: InvoiceLine) => moneyToCents(l.amount);
const cmpCents = (a: bigint, b: bigint) => (a < b ? -1 : a > b ? 1 : 0);

/** The independent JS check for tail spend: exact cents over the lines themselves. */
function jsTail(lines: InvoiceLine[], under: string) {
  const perSupplier = [...group(lines, (l) => l.supplierName)].map(([supplier, ls]) => ({
    supplier,
    cents: sumCents(ls, amountCents),
    lines: ls.length,
  }));
  const tail = perSupplier.filter((s) => s.cents < moneyToCents(under)).sort((a, b) => cmpCents(a.cents, b.cents));
  return {
    suppliers: tail.length,
    amount: centsToMoney(tail.reduce((s, t) => s + t.cents, 0n)),
    allSuppliers: perSupplier.length,
    spend: centsToMoney(sumCents(lines, amountCents)),
    rows: tail.map((t) => ({ supplier: t.supplier, amount: centsToMoney(t.cents), lines: t.lines })),
  };
}

/** The independent JS check for price differences, written from the formula in the plan. */
function jsPrices(lines: InvoiceLine[]) {
  const rows = [];
  for (const [description, ls] of group(lines, (l) => l.description)) {
    const prices = ls.map((l) => moneyToCents(l.unitPrice));
    const lowest = prices.reduce((a, b) => (b < a ? b : a));
    const highest = prices.reduce((a, b) => (b > a ? b : a));
    const suppliers = group(ls, (l) => l.supplierName);
    if (suppliers.size < 2 || lowest === highest) continue;
    const savingOf = (xs: InvoiceLine[]) => sumCents(xs, (l) => (moneyToCents(l.unitPrice) - lowest) * BigInt(l.quantity));
    rows.push({
      description,
      suppliers: suppliers.size,
      lines: ls.length,
      quantity: ls.reduce((s, l) => s + l.quantity, 0),
      amount: centsToMoney(sumCents(ls, amountCents)),
      lowest: centsToMoney(lowest),
      lowestSuppliers: [...new Set(ls.filter((l) => moneyToCents(l.unitPrice) === lowest).map((l) => l.supplierName))],
      highest: centsToMoney(highest),
      savingCents: savingOf(ls),
      bySupplier: [...suppliers].map(([supplier, xs]) => ({
        supplier,
        minPrice: centsToMoney(xs.map((l) => moneyToCents(l.unitPrice)).reduce((a, b) => (b < a ? b : a))),
        maxPrice: centsToMoney(xs.map((l) => moneyToCents(l.unitPrice)).reduce((a, b) => (b > a ? b : a))),
        lines: xs.length,
        quantity: xs.reduce((s, l) => s + l.quantity, 0),
        amount: centsToMoney(sumCents(xs, amountCents)),
        saving: centsToMoney(savingOf(xs)),
      })),
    });
  }
  rows.sort((a, b) => cmpCents(b.savingCents, a.savingCents));
  return {
    descriptions: rows.length,
    saving: centsToMoney(rows.reduce((s, r) => s + r.savingCents, 0n)),
    spend: centsToMoney(sumCents(lines, amountCents)),
    rows,
  };
}

/** A second check, in hand-written SQL kept separate from the route's queries. */
async function sqlCheck(year: number, currency: string, under: string) {
  const rows = <T>(q: ReturnType<typeof sql>) => db.execute(q) as unknown as Promise<T[]>;
  const scope = sql`extract(year from date) = ${year} and currency = ${currency}`;
  const [tail] = await rows<{ suppliers: number; amount: string }>(sql`
    select count(*)::int as suppliers, coalesce(sum(total), 0)::numeric(20,2)::text as amount
    from (select sum(amount) as total from invoice_lines where ${scope} group by supplier_name) t
    where total < ${under}::numeric`);
  const [prices] = await rows<{ descriptions: number; saving: string }>(sql`
    select count(*)::int as descriptions, coalesce(sum(saving), 0)::numeric(20,2)::text as saving
    from (
      select i.description, sum((i.unit_price - m.lowest) * i.quantity) as saving
      from invoice_lines i
      join (select description, min(unit_price) as lowest from invoice_lines where ${scope} group by description) m
        on m.description = i.description
      where ${scope}
      group by i.description
      having count(distinct i.supplier_name) > 1 and count(distinct i.unit_price) > 1
    ) d`);
  return { tail: tail!, prices: prices! };
}

describe('GET /savings/tail', () => {
  describe('numbers match the checks (200 seed lines)', () => {
    beforeEach(() => load(LINES));

    it.each(['10000.00', '1000.00'])('under %s: count, total, every row in order', async (under) => {
      const expected = jsTail(LINES, under);
      const first = await getTail(under === '10000.00' ? '' : `under=${under}`);
      const rest = await getTail(`under=${under}&page=2`);
      expect(first).toMatchObject({ year: 2026, currency: 'USD', years: [2026], currencies: ['USD'], under, page: 1 });
      expect({ ...first, rows: [...first.rows, ...rest.rows] }).toMatchObject(expected);
      expect(first.rows).toHaveLength(Math.min(PAGE_SIZE, expected.suppliers));

      const check = await sqlCheck(2026, 'USD', under);
      expect({ suppliers: first.suppliers, amount: first.amount }).toEqual(check.tail);
    });

    it('matches the numbers the Playwright tests expect', async () => {
      expect(await getTail()).toMatchObject({ suppliers: 87, amount: '77152.73', allSuppliers: 89, spend: '120958.32' });
      expect(await getTail('under=1000')).toMatchObject({ suppliers: 65, amount: '22976.66' });
    });

    it('pages: 50, then the rest, then none', async () => {
      expect((await getTail()).rows).toHaveLength(50);
      expect((await getTail('page=2')).rows).toHaveLength(37);
      expect(await getTail('page=3')).toMatchObject({ page: 3, rows: [], suppliers: 87 });
    });
  });

  describe('edges', () => {
    it('a supplier at exactly the amount is not tail; ties are ordered by name', async () => {
      await load([
        line({ supplierName: 'Exact', unitPrice: '100.00' }),
        line({ supplierName: 'Beta', unitPrice: '40.00' }),
        line({ supplierName: 'Alpha', unitPrice: '40.00' }),
        line({ supplierName: 'Small', unitPrice: '10.00' }),
        line({ supplierName: 'Small', unitPrice: '15.00' }), // 2 lines, 25.00 together
      ]);
      const tail = await getTail('under=100');
      expect(tail.rows).toEqual([
        { supplier: 'Small', amount: '25.00', lines: 2 },
        { supplier: 'Alpha', amount: '40.00', lines: 1 },
        { supplier: 'Beta', amount: '40.00', lines: 1 },
      ]);
      expect(tail).toMatchObject({ suppliers: 3, amount: '105.00', allSuppliers: 4, spend: '205.00' });
    });

    it('nothing under the amount: zeros and no rows, with the real totals', async () => {
      await load(LINES);
      expect(await getTail('under=10')).toMatchObject({ suppliers: 0, amount: '0.00', allSuppliers: 89, rows: [] });
    });
  });
});

describe('GET /savings/prices', () => {
  describe('numbers match the checks (200 seed lines)', () => {
    beforeEach(() => load(LINES));

    it('count, saving and every row, largest saving first', async () => {
      const expected = jsPrices(LINES);
      const prices = await getPrices();
      expect(prices).toMatchObject({ year: 2026, currency: 'USD', years: [2026], currencies: ['USD'], page: 1 });
      expect({ descriptions: prices.descriptions, saving: prices.saving, spend: prices.spend }).toEqual({
        descriptions: expected.descriptions,
        saving: expected.saving,
        spend: expected.spend,
      });
      expect(prices.rows.map((r) => r.description)).toEqual(expected.rows.map((r) => r.description));

      for (const [i, row] of prices.rows.entries()) {
        const want = expected.rows[i]!;
        expect(row).toMatchObject({
          suppliers: want.suppliers,
          lines: want.lines,
          quantity: want.quantity,
          amount: want.amount,
          highest: want.highest,
          saving: centsToMoney(want.savingCents),
          lowest: { price: want.lowest },
        });
        expect(want.lowestSuppliers).toContain(row.lowest.supplier);
        // Same suppliers and numbers; cheapest first (names among equal prices follow the collation).
        expect(row.bySupplier).toEqual(expect.arrayContaining(want.bySupplier));
        expect(row.bySupplier).toHaveLength(want.bySupplier.length);
        const mins = row.bySupplier.map((s) => moneyToCents(s.minPrice));
        expect(mins).toEqual([...mins].sort(cmpCents));
        // Per-supplier savings add up to the row's.
        expect(centsToMoney(row.bySupplier.reduce((s, b) => s + moneyToCents(b.saving), 0n))).toBe(row.saving);
      }

      const check = await sqlCheck(2026, 'USD', '10000.00');
      expect({ descriptions: prices.descriptions, saving: prices.saving }).toEqual(check.prices);
    });

    it('matches the numbers the Playwright tests expect', async () => {
      const prices = await getPrices();
      expect(prices).toMatchObject({ descriptions: 33, saving: '4059.49' });
      expect(prices.rows[0]).toMatchObject({
        description: 'Mobile plan (per line, monthly)',
        suppliers: 4,
        lowest: { price: '37.10', supplier: 'Clearwater Utilities' },
        highest: '45.11',
        saving: '710.54',
      });
      expect(prices.rows[0]!.bySupplier.map((s) => [s.supplier, s.minPrice, s.quantity, s.amount, s.saving])).toEqual([
        ['Clearwater Utilities', '37.10', 76, '2819.60', '0.00'],
        ['Wavecall Mobile', '42.94', 70, '3005.80', '408.80'],
        ['Coolwater Dispensers', '44.99', 22, '989.78', '173.58'],
        ['Recycle Right', '45.11', 16, '721.76', '128.16'],
      ]);
      expect(prices.rows.at(-1)).toMatchObject({ description: 'Ballpoint pens (box of 50)', saving: '2.38' });
    });
  });

  describe('what counts as a price difference', () => {
    it('one supplier at two prices is not one; two suppliers at one price is not one', async () => {
      await load([
        line({ description: 'Solo', supplierName: 'A', unitPrice: '10.00' }),
        line({ description: 'Solo', supplierName: 'A', unitPrice: '12.00' }),
        line({ description: 'Same', supplierName: 'A', unitPrice: '5.00' }),
        line({ description: 'Same', supplierName: 'B', unitPrice: '5.00' }),
      ]);
      expect(await getPrices()).toMatchObject({ descriptions: 0, saving: '0.00', spend: '32.00', rows: [] });
    });

    it('the saving counts every line above the lowest price, including the cheapest supplier\'s own dearer lines', async () => {
      await load([
        line({ description: 'Toner', supplierName: 'Cheap', unitPrice: '10.00', quantity: 3 }),
        line({ description: 'Toner', supplierName: 'Cheap', unitPrice: '11.00', quantity: 1 }),
        line({ description: 'Toner', supplierName: 'Dear', unitPrice: '12.50', quantity: 2 }),
      ]);
      const [row] = (await getPrices()).rows;
      expect(row).toMatchObject({
        suppliers: 2,
        lines: 3,
        quantity: 6,
        amount: '66.00',
        lowest: { price: '10.00', supplier: 'Cheap' },
        highest: '12.50',
        saving: '6.00', // 1 × 1.00 + 2 × 2.50
      });
      expect(row!.bySupplier).toEqual([
        { supplier: 'Cheap', minPrice: '10.00', maxPrice: '11.00', lines: 2, quantity: 4, amount: '41.00', saving: '1.00' },
        { supplier: 'Dear', minPrice: '12.50', maxPrice: '12.50', lines: 1, quantity: 2, amount: '25.00', saving: '5.00' },
      ]);
    });

    it('ties: the lowest price by the first name; equal savings by description', async () => {
      await load([
        line({ description: 'B item', supplierName: 'Zed', unitPrice: '1.00' }),
        line({ description: 'B item', supplierName: 'Amy', unitPrice: '1.00' }),
        line({ description: 'B item', supplierName: 'Max', unitPrice: '2.00' }),
        line({ description: 'A item', supplierName: 'Zed', unitPrice: '3.00' }),
        line({ description: 'A item', supplierName: 'Amy', unitPrice: '4.00' }),
      ]);
      const prices = await getPrices();
      expect(prices.rows.map((r) => [r.description, r.saving, r.lowest.supplier])).toEqual([
        ['A item', '1.00', 'Zed'],
        ['B item', '1.00', 'Amy'],
      ]);
      expect(prices.rows[1]!.bySupplier.map((s) => s.supplier)).toEqual(['Amy', 'Zed', 'Max']);
    });

    it(`pages: ${PAGE_SIZE} descriptions, then the rest`, async () => {
      // 51 descriptions; description i saves i cents, so the order is known.
      await load(
        Array.from({ length: 51 }, (_, i) => [
          line({ description: `Item ${String(i).padStart(2, '0')}`, supplierName: 'A', unitPrice: '1.00' }),
          line({ description: `Item ${String(i).padStart(2, '0')}`, supplierName: 'B', unitPrice: centsToMoney(101n + BigInt(i)) }),
        ]).flat(),
      );
      const first = await getPrices();
      expect(first.descriptions).toBe(51);
      expect(first.rows).toHaveLength(PAGE_SIZE);
      expect(first.rows[0]!.description).toBe('Item 50');
      const second = await getPrices('page=2');
      expect(second.rows.map((r) => r.description)).toEqual(['Item 00']);
      expect(second.rows[0]!.bySupplier).toHaveLength(2);
    });
  });
});

describe('both routes: year and currency', () => {
  const mixed = [
    line({ date: '2025-06-01', supplierName: 'Old A', description: 'Pen', unitPrice: '1.00', quantity: 10 }),
    line({ date: '2025-12-31', supplierName: 'Old B', description: 'Pen', unitPrice: '2.00', quantity: 5 }),
    line({ date: '2026-01-01', supplierName: 'New', description: 'Pen', unitPrice: '3.00' }),
    line({ date: '2026-02-01', supplierName: 'Euro', description: 'Pen', unitPrice: '1.00', currency: 'EUR' }),
    line({ date: '2026-02-02', supplierName: 'Euro 2', description: 'Pen', unitPrice: '9.00', currency: 'EUR' }),
  ];
  beforeEach(() => load(mixed));

  it('defaults to the latest year and its largest currency; lists years latest first', async () => {
    const tail = await getTail();
    expect(tail).toMatchObject({ year: 2026, currency: 'EUR', years: [2026, 2025], currencies: ['EUR', 'USD'] });
    expect(tail).toMatchObject({ suppliers: 2, amount: '10.00', allSuppliers: 2 });
    expect(await getPrices()).toMatchObject({ year: 2026, currency: 'EUR', descriptions: 1, saving: '8.00', spend: '10.00' });
  });

  it('reads one calendar year (Jan 1 to Dec 31) and one currency, never mixing them', async () => {
    expect(await getTail('year=2025')).toMatchObject({ year: 2025, currency: 'USD', currencies: ['USD'], suppliers: 2, amount: '20.00' });
    const prices = await getPrices('year=2025');
    expect(prices).toMatchObject({ descriptions: 1, saving: '5.00', spend: '20.00' });
    expect(prices.rows[0]!.bySupplier.map((s) => s.supplier)).toEqual(['Old A', 'Old B']);

    // 2026 in USD: one supplier, so no price difference (the 2025 and EUR lines don't count).
    expect(await getPrices('year=2026&currency=USD')).toMatchObject({ descriptions: 0, spend: '3.00' });
    expect(await getTail('year=2026&currency=USD')).toMatchObject({ suppliers: 1, amount: '3.00', allSuppliers: 1 });
  });

  it('a year or currency with no lines: zeros, with the real lists to offer', async () => {
    expect(await getTail('year=2020')).toMatchObject({ year: 2020, currency: null, years: [2026, 2025], currencies: [], suppliers: 0, rows: [] });
    expect(await getPrices('year=2026&currency=JPY')).toMatchObject({
      currency: 'JPY',
      currencies: ['EUR', 'USD'],
      descriptions: 0,
      saving: '0.00',
      spend: '0.00',
      rows: [],
    });
  });
});

describe('nothing imported', () => {
  it('both routes answer with zeros', async () => {
    const scope = { year: null, currency: null, years: [], currencies: [], page: 1, rows: [] };
    expect(await getTail()).toEqual({ ...scope, under: '10000.00', suppliers: 0, amount: '0.00', allSuppliers: 0, spend: '0.00' });
    expect(await getPrices()).toEqual({ ...scope, descriptions: 0, saving: '0.00', spend: '0.00' });
  });
});

describe('validation', () => {
  it.each([
    ['/savings/tail?year=26', 'year'],
    ['/savings/tail?currency=usd', 'currency'],
    ['/savings/tail?under=0', 'under'],
    ['/savings/tail?under=abc', 'under'],
    ['/savings/tail?page=0', 'page'],
    ['/savings/prices?year=next', 'year'],
    ['/savings/prices?page=1.5', 'page'],
  ])('%s is a 400 naming %s', async (url, name) => {
    const res = await app.inject({ method: 'GET', url });
    expect(res.statusCode).toBe(400);
    expect(ApiError.parse(res.json()).message).toMatch(new RegExp(`^${name}: `));
  });

  it('ignores unknown parameters (and prices ignores under)', async () => {
    await load(LINES);
    expect((await getTail('utm_source=x')).suppliers).toBe(87);
    expect((await getPrices('under=0&utm_source=x')).descriptions).toBe(33);
  });
});

it('both answer on 20,000 lines in under 300 ms', async () => {
  await load(generateInvoiceLines({ seed: 42, count: 20_000 }));
  for (const [name, fetch] of [
    ['tail', () => getTail()],
    ['prices', () => getPrices()],
  ] as const) {
    await fetch(); // warm-up
    const times: number[] = [];
    for (let i = 0; i < 5; i++) {
      const started = performance.now();
      await fetch();
      times.push(performance.now() - started);
    }
    const worst = Math.max(...times);
    console.info(`savings/${name} on 20,000 lines: worst of 5 = ${worst.toFixed(1)} ms`);
    expect(worst).toBeLessThan(300);
  }
}, 60_000);
