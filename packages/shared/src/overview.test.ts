import { describe, expect, it } from 'vitest';
import {
  categoryFilter,
  MoneySum,
  Overview,
  OverviewQuery,
  parseOverviewSearch,
  spendHref,
  TOP_SUPPLIERS,
  toOverviewSearch,
} from './overview';
import { parseSpendSearch } from './spend';

describe('OverviewQuery (strict, for the API)', () => {
  it('accepts no currency or a 3-letter code', () => {
    expect(OverviewQuery.parse({})).toEqual({});
    expect(OverviewQuery.parse({ currency: 'EUR' })).toEqual({ currency: 'EUR' });
  });

  it.each(['usd', 'US', 'USDX', '', 'U$D'])('refuses currency %j', (currency) => {
    expect(OverviewQuery.safeParse({ currency }).success).toBe(false);
  });

  it('ignores unknown parameters, like SpendQuery', () => {
    expect(OverviewQuery.parse({ currency: 'USD', utm_source: 'newsletter' })).toEqual({ currency: 'USD' });
  });
});

describe('parseOverviewSearch (forgiving, for the web)', () => {
  it('reads a valid currency', () => {
    expect(parseOverviewSearch(new URLSearchParams('currency=MAD'))).toEqual({ currency: 'MAD' });
  });

  it('drops a missing or bad currency and ignores other parameters', () => {
    expect(parseOverviewSearch(new URLSearchParams(''))).toEqual({});
    expect(parseOverviewSearch(new URLSearchParams('currency=not-a-code&x=1'))).toEqual({});
  });

  it('round-trips through toOverviewSearch', () => {
    expect(toOverviewSearch({}).toString()).toBe('');
    expect(toOverviewSearch({ currency: 'EUR' }).toString()).toBe('currency=EUR');
    expect(parseOverviewSearch(toOverviewSearch({ currency: 'EUR' }))).toEqual({ currency: 'EUR' });
  });
});

describe('MoneySum', () => {
  it('accepts sums longer than one Money value, with exactly 2 places', () => {
    expect(MoneySum.safeParse('0.00').success).toBe(true);
    expect(MoneySum.safeParse('120958.32').success).toBe(true);
    expect(MoneySum.safeParse('12345678901234567.89').success).toBe(true);
  });

  it.each(['1', '1.5', '1.234', '-1.00', '1e5', ' 1.00'])('refuses %j', (value) => {
    expect(MoneySum.safeParse(value).success).toBe(false);
  });
});

describe('Overview', () => {
  const supplier = (n: number) => ({ supplier: `Supplier ${n}`, amount: '1.00', lines: 1 });
  const base = {
    currency: 'USD',
    currencies: [{ currency: 'USD', amount: '10.00', lines: 2 }],
    totals: { amount: '10.00', lines: 2, suppliers: 2, from: '2026-01-01', to: '2026-02-01' },
    byCategory: [
      { category: 'Travel', amount: '9.00', lines: 1 },
      { category: null, amount: '1.00', lines: 1 },
    ],
    topSuppliers: [supplier(1)],
  };

  it('accepts a response, with null for lines that have no category', () => {
    expect(Overview.parse(base)).toEqual(base);
  });

  it('accepts the empty response', () => {
    const empty = {
      currency: null,
      currencies: [],
      totals: { amount: '0.00', lines: 0, suppliers: 0, from: null, to: null },
      byCategory: [],
      topSuppliers: [],
    };
    expect(Overview.parse(empty)).toEqual(empty);
  });

  it(`allows at most ${TOP_SUPPLIERS} suppliers`, () => {
    const withSuppliers = (n: number) => ({ ...base, topSuppliers: Array.from({ length: n }, (_, i) => supplier(i)) });
    expect(Overview.safeParse(withSuppliers(TOP_SUPPLIERS)).success).toBe(true);
    expect(Overview.safeParse(withSuppliers(TOP_SUPPLIERS + 1)).success).toBe(false);
  });

  it('refuses an unknown category and a float amount', () => {
    expect(Overview.safeParse({ ...base, byCategory: [{ category: 'Snacks', amount: '1.00', lines: 1 }] }).success).toBe(
      false,
    );
    expect(Overview.safeParse({ ...base, totals: { ...base.totals, amount: 10 } }).success).toBe(false);
  });
});

describe('categoryFilter and spendHref', () => {
  it('maps no category to "none"', () => {
    expect(categoryFilter(null)).toBe('none');
    expect(categoryFilter('IT Hardware')).toBe('IT Hardware');
  });

  it('builds table links the table reads back', () => {
    expect(spendHref({})).toBe('/spend');
    expect(spendHref({ category: 'IT Hardware' })).toBe('/spend?category=IT+Hardware');
    expect(spendHref({ category: categoryFilter(null) })).toBe('/spend?category=none');

    const href = spendHref({ category: 'Software & SaaS', from: '2026-01-01' });
    const search = new URL(href, 'http://x').searchParams;
    expect(parseSpendSearch(search)).toMatchObject({ category: 'Software & SaaS', from: '2026-01-01', page: 1 });
  });
});
