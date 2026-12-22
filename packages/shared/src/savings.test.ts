import { describe, expect, it } from 'vitest';
import {
  DEFAULT_SAVINGS_SEARCH,
  DEFAULT_TAIL_UNDER,
  parseSavingsSearch,
  PriceDifferences,
  PriceQuery,
  priceQueryOf,
  PriceRow,
  shareOf,
  TailQuery,
  tailQueryOf,
  TailSpend,
  TailUnder,
  toSavingsSearch,
} from './savings';
import { PAGE_SIZE } from './spend';

const search = (s: string) => parseSavingsSearch(new URLSearchParams(s));
const issues = (r: { success: boolean; error?: { issues: { path: PropertyKey[]; message: string }[] } }) =>
  r.error?.issues.map((i) => [i.path.join('.'), i.message]);

describe('TailUnder', () => {
  it.each([
    ['10000', '10000.00'],
    ['1000.5', '1000.50'],
    [' 0.01 ', '0.01'],
    ['007', '7.00'],
  ])('reads %j as %j', (raw, money) => {
    expect(TailUnder.parse(raw)).toBe(money);
  });

  it('refuses zero, with a message the page shows', () => {
    expect(issues(TailUnder.safeParse('0'))).toEqual([['', 'Expected an amount more than 0']]);
    expect(TailUnder.safeParse('0.00').success).toBe(false);
  });

  it.each(['', 'lots', '-5', '1,000', '1.234', '1e3', '1234567890123'])('refuses %j', (raw) => {
    expect(TailUnder.safeParse(raw).success).toBe(false);
  });
});

describe('TailQuery and PriceQuery (strict, for the API)', () => {
  it('defaults: no year or currency (the API picks), page 1, $10,000', () => {
    expect(TailQuery.parse({})).toEqual({ page: 1, under: DEFAULT_TAIL_UNDER });
    expect(PriceQuery.parse({})).toEqual({ page: 1 });
  });

  it('reads every parameter from its URL string', () => {
    expect(TailQuery.parse({ year: '2026', currency: 'EUR', page: '2', under: '1000' })).toEqual({
      year: 2026,
      currency: 'EUR',
      page: 2,
      under: '1000.00',
    });
    expect(PriceQuery.parse({ year: '2025', currency: 'USD', page: '3' })).toEqual({ year: 2025, currency: 'USD', page: 3 });
  });

  it('ignores unknown parameters, and PriceQuery ignores under', () => {
    expect(TailQuery.parse({ utm_source: 'x' })).toEqual({ page: 1, under: DEFAULT_TAIL_UNDER });
    expect(PriceQuery.parse({ under: '5' })).toEqual({ page: 1 });
  });

  it.each([
    ['year', '26'],
    ['year', '20260'],
    ['year', '0999'],
    ['year', 'next'],
    ['currency', 'usd'],
    ['page', '0'],
    ['page', '1.5'],
    ['under', '0'],
    ['under', 'abc'],
  ])('refuses %s=%j, reported by name', (name, value) => {
    const result = TailQuery.safeParse({ [name]: value });
    expect(result.success).toBe(false);
    expect(issues(result)?.map(([path]) => path)).toEqual([name]);
  });
});

describe('parseSavingsSearch (forgiving, for the web)', () => {
  it('the plain URL is the default view', () => {
    expect(search('')).toEqual(DEFAULT_SAVINGS_SEARCH);
  });

  it('reads every parameter', () => {
    expect(search('year=2025&currency=EUR&under=1000&tailPage=2&pricePage=3')).toEqual({
      year: 2025,
      currency: 'EUR',
      under: '1000.00',
      tailPage: 2,
      pricePage: 3,
    });
  });

  it('drops each bad parameter to its default and keeps the rest', () => {
    expect(search('year=soon&currency=$$&under=lots&tailPage=-1&pricePage=2')).toEqual({ ...DEFAULT_SAVINGS_SEARCH, pricePage: 2 });
    expect(search('under=0&year=2026')).toEqual({ ...DEFAULT_SAVINGS_SEARCH, year: 2026 });
  });
});

describe('toSavingsSearch', () => {
  it('leaves out defaults, so the default view is plain /savings', () => {
    expect(toSavingsSearch(DEFAULT_SAVINGS_SEARCH).toString()).toBe('');
  });

  it('writes what the Playwright tests expect', () => {
    expect(toSavingsSearch({ ...DEFAULT_SAVINGS_SEARCH, under: '1000.00' }).toString()).toBe('under=1000.00');
    expect(toSavingsSearch({ ...DEFAULT_SAVINGS_SEARCH, year: 2025 }).toString()).toBe('year=2025');
  });

  it('round-trips through parseSavingsSearch', () => {
    const full = { year: 2025, currency: 'MAD', under: '2500.50', tailPage: 2, pricePage: 4 };
    expect(parseSavingsSearch(toSavingsSearch(full))).toEqual(full);
  });
});

describe('tailQueryOf / priceQueryOf', () => {
  it('turn the page URL into each route query, leaving out what the API picks', () => {
    expect(tailQueryOf(DEFAULT_SAVINGS_SEARCH)).toEqual({ under: '10000.00', page: '1' });
    expect(priceQueryOf(DEFAULT_SAVINGS_SEARCH)).toEqual({ page: '1' });
    const s = { year: 2025, currency: 'EUR', under: '500.00', tailPage: 2, pricePage: 3 };
    expect(tailQueryOf(s)).toEqual({ year: '2025', currency: 'EUR', under: '500.00', page: '2' });
    expect(priceQueryOf(s)).toEqual({ year: '2025', currency: 'EUR', page: '3' });
  });

  it('each output passes the strict API schema', () => {
    const s = { year: 2025, currency: 'EUR', under: '500.00', tailPage: 2, pricePage: 3 };
    expect(TailQuery.parse(tailQueryOf(s))).toEqual({ year: 2025, currency: 'EUR', under: '500.00', page: 2 });
    expect(PriceQuery.parse(priceQueryOf(s))).toEqual({ year: 2025, currency: 'EUR', page: 3 });
  });
});

describe('shareOf', () => {
  it('matches the Playwright numbers', () => {
    expect(shareOf('77152.73', '120958.32')).toBeCloseTo(0.6378, 4);
    expect(shareOf('22976.66', '120958.32')).toBeCloseTo(0.19, 4);
    expect(shareOf('4059.49', '120958.32')).toBeCloseTo(0.0336, 4);
  });

  it('is exact on totals beyond float precision, and 0 for an empty whole', () => {
    expect(shareOf('45035996273704.96', '90071992547409.92')).toBe(0.5);
    expect(shareOf('0.00', '0.00')).toBe(0);
    expect(shareOf('5.00', '5.00')).toBe(1);
  });
});

const row = (over: Record<string, unknown> = {}) => ({
  description: 'Toner',
  suppliers: 2,
  lines: 3,
  quantity: 10,
  amount: '110.00',
  lowest: { price: '10.00', supplier: 'A' },
  highest: '12.00',
  saving: '10.00',
  bySupplier: [
    { supplier: 'A', minPrice: '10.00', maxPrice: '10.00', lines: 1, quantity: 5, amount: '50.00', saving: '0.00' },
    { supplier: 'B', minPrice: '12.00', maxPrice: '12.00', lines: 2, quantity: 5, amount: '60.00', saving: '10.00' },
  ],
  ...over,
});

const scope = { year: 2026, currency: 'USD', years: [2026], currencies: ['USD'] };

describe('response schemas', () => {
  it('PriceRow needs 2 or more suppliers', () => {
    expect(PriceRow.safeParse(row()).success).toBe(true);
    expect(PriceRow.safeParse(row({ suppliers: 1 })).success).toBe(false);
    expect(PriceRow.safeParse(row({ bySupplier: [row().bySupplier[0]] })).success).toBe(false);
  });

  it('PriceDifferences and TailSpend: at most a page of rows; amounts stay decimal strings', () => {
    const prices = { ...scope, descriptions: 1, saving: '10.00', spend: '110.00', page: 1, rows: [row()] };
    expect(PriceDifferences.safeParse(prices).success).toBe(true);
    expect(PriceDifferences.safeParse({ ...prices, rows: Array(PAGE_SIZE + 1).fill(row()) }).success).toBe(false);
    expect(PriceDifferences.safeParse({ ...prices, saving: 10 }).success).toBe(false);

    const tail = {
      ...scope,
      under: '10000.00',
      suppliers: 1,
      amount: '25.93',
      allSuppliers: 2,
      spend: '100.00',
      page: 1,
      rows: [{ supplier: 'Railpass Express', amount: '25.93', lines: 1 }],
    };
    expect(TailSpend.safeParse(tail).success).toBe(true);
    expect(TailSpend.safeParse({ ...tail, amount: '25.9' }).success).toBe(false);
  });

  it('no data at all: year and currency are null', () => {
    const empty = { year: null, currency: null, years: [], currencies: [] };
    expect(PriceDifferences.safeParse({ ...empty, descriptions: 0, saving: '0.00', spend: '0.00', page: 1, rows: [] }).success).toBe(true);
  });
});
