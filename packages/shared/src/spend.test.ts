import { describe, expect, it } from 'vitest';
import {
  DEFAULT_SPEND_QUERY,
  hasFilters,
  MAX_PAGE,
  PAGE_SIZE,
  parseSpendSearch,
  SORT_COLUMNS,
  SpendPage,
  SpendQuery,
  toSpendSearch,
  type SpendQuery as SpendQueryT,
} from './spend';
import { INVOICE_CSV_COLUMNS } from './invoice-line';

const issues = (input: Record<string, unknown>) =>
  SpendQuery.safeParse(input).error?.issues.map((i) => ({ param: i.path.join('.'), message: i.message })) ?? [];

const search = (s: string) => parseSpendSearch(new URLSearchParams(s));

describe('SpendQuery (strict, for the API)', () => {
  it('fills in the defaults: page 1, date, newest first, no filters', () => {
    expect(SpendQuery.parse({})).toEqual({ page: 1, sort: 'date', dir: 'desc' });
    expect(SpendQuery.parse({})).toEqual(DEFAULT_SPEND_QUERY);
  });

  it('reads and normalises every parameter', () => {
    expect(
      SpendQuery.parse({
        page: '3',
        sort: 'amount',
        dir: 'asc',
        supplier: '  vertex ',
        category: 'IT Hardware',
        from: '2026-03-01',
        to: '2026-03-31',
        min: '100',
        max: '5000.5',
      }),
    ).toEqual({
      page: 3,
      sort: 'amount',
      dir: 'asc',
      supplier: 'vertex',
      category: 'IT Hardware',
      from: '2026-03-01',
      to: '2026-03-31',
      min: '100.00',
      max: '5000.50',
    });
  });

  it('treats empty text as not set and accepts "none" for no category', () => {
    expect(SpendQuery.parse({ supplier: '   ', category: 'none' })).toEqual({ ...DEFAULT_SPEND_QUERY, category: 'none' });
  });

  it('allows every table column as a sort, and nothing else', () => {
    expect(SORT_COLUMNS).toEqual(INVOICE_CSV_COLUMNS.map(([, field]) => field));
    for (const sort of SORT_COLUMNS) expect(SpendQuery.parse({ sort }).sort).toBe(sort);
  });

  it('allows a range with equal ends', () => {
    expect(issues({ from: '2026-03-01', to: '2026-03-01', min: '5', max: '5.00' })).toEqual([]);
  });

  it('ignores unknown parameters', () => {
    expect(SpendQuery.parse({ utm_source: 'x' })).toEqual(DEFAULT_SPEND_QUERY);
  });

  it.each([
    [{ page: '0' }, 'page', 'Expected a whole number of at least 1'],
    [{ page: '-1' }, 'page', 'Expected a whole number of at least 1'],
    [{ page: '1.5' }, 'page', 'Expected a whole number of at least 1'],
    [{ page: 'abc' }, 'page', 'Expected a whole number of at least 1'],
    [{ page: String(MAX_PAGE + 1) }, 'page', `At most ${MAX_PAGE}`],
    [{ sort: 'id' }, 'sort', expect.stringMatching(/^Expected one of: date, supplierName/)],
    [{ dir: 'up' }, 'dir', 'Expected asc or desc'],
    [{ category: 'Snacks' }, 'category', 'Expected a category or "none"'],
    [{ from: '2026-02-30' }, 'from', 'Expected a valid date (YYYY-MM-DD)'],
    [{ to: 'yesterday' }, 'to', 'Expected a valid date (YYYY-MM-DD)'],
    [{ min: '-5' }, 'min', 'Expected an amount such as 100 or 99.50'],
    [{ max: '1.234' }, 'max', 'Expected an amount such as 100 or 99.50'],
    [{ supplier: 'x'.repeat(201) }, 'supplier', 'At most 200 characters'],
    [{ from: '2026-04-01', to: '2026-03-01' }, 'to', '"from" must not be after "to"'],
    [{ min: '500', max: '99.99' }, 'max', '"min" must not be above "max"'],
  ])('rejects %o', (input, param, message) => {
    expect(issues(input)).toEqual([{ param, message }]);
  });

  it('compares money ranges as amounts, not as text', () => {
    // As text "9" > "10"; as amounts 9 < 10.
    expect(issues({ min: '9', max: '10' })).toEqual([]);
  });

  it('reports a bad value without also checking its range (no crash on min=abc)', () => {
    expect(issues({ min: 'abc', max: '10' })).toEqual([
      { param: 'min', message: 'Expected an amount such as 100 or 99.50' },
    ]);
  });

  it('rejects a repeated parameter, which arrives as a list', () => {
    expect(issues({ page: ['1', '2'] })).toHaveLength(1);
  });
});

describe('parseSpendSearch (forgiving, for the web)', () => {
  it('reads a full URL', () => {
    expect(search('page=2&sort=amount&dir=desc&category=IT+Hardware&supplier=vertex&min=100')).toEqual({
      page: 2,
      sort: 'amount',
      dir: 'desc',
      category: 'IT Hardware',
      supplier: 'vertex',
      min: '100.00',
    });
  });

  it('drops only the bad parameters and keeps the rest', () => {
    expect(search('page=abc&sort=nope&dir=sideways&category=IT%20Hardware')).toEqual({
      ...DEFAULT_SPEND_QUERY,
      category: 'IT Hardware',
    });
  });

  it('drops both ends of a range in the wrong order', () => {
    expect(search('from=2026-04-01&to=2026-03-01&min=1&max=2')).toEqual({ ...DEFAULT_SPEND_QUERY, min: '1.00', max: '2.00' });
  });

  it('gives the default view for an empty URL', () => {
    expect(search('')).toEqual(DEFAULT_SPEND_QUERY);
  });
});

describe('toSpendSearch', () => {
  it('writes nothing for the default view', () => {
    expect(toSpendSearch(DEFAULT_SPEND_QUERY).toString()).toBe('');
  });

  it('writes sort and direction together unless both are the default', () => {
    expect(toSpendSearch({ ...DEFAULT_SPEND_QUERY, sort: 'amount' }).toString()).toBe('sort=amount&dir=desc');
    expect(toSpendSearch({ ...DEFAULT_SPEND_QUERY, dir: 'asc' }).toString()).toBe('sort=date&dir=asc');
  });

  it('writes filters, then sort, then page', () => {
    const query: SpendQueryT = {
      page: 2,
      sort: 'amount',
      dir: 'asc',
      supplier: 'vertex',
      category: 'none',
      from: '2026-03-01',
      to: '2026-03-31',
      min: '100.00',
      max: '5000.00',
    };
    expect(toSpendSearch(query).toString()).toBe(
      'supplier=vertex&category=none&from=2026-03-01&to=2026-03-31&min=100.00&max=5000.00&sort=amount&dir=asc&page=2',
    );
  });

  it.each<SpendQueryT>([
    DEFAULT_SPEND_QUERY,
    { page: 7, sort: 'supplierName', dir: 'asc' },
    { page: 1, sort: 'date', dir: 'desc', category: 'Marketing', from: '2026-01-01' },
    { page: 3, sort: 'category', dir: 'desc', supplier: 'A & B, "C"', min: '0.50', max: '0.50' },
  ])('round-trips through the URL: %o', (query) => {
    expect(parseSpendSearch(new URLSearchParams(toSpendSearch(query).toString()))).toEqual(query);
  });
});

describe('hasFilters', () => {
  it('is false for sort and page alone, true for any filter', () => {
    expect(hasFilters({ page: 4, sort: 'amount', dir: 'asc' })).toBe(false);
    expect(hasFilters({ ...DEFAULT_SPEND_QUERY, max: '1.00' })).toBe(true);
  });
});

describe('SpendPage', () => {
  const row = {
    id: 1,
    date: '2026-03-04',
    supplierName: 'ACME Corp',
    description: 'Toner',
    category: null,
    quantity: 1,
    unitPrice: '1.00',
    amount: '1.00',
    currency: 'USD',
    businessUnit: 'IT',
  };

  it(`accepts up to ${PAGE_SIZE} rows and refuses more`, () => {
    const page = (n: number) => ({ rows: Array(n).fill(row), page: 1, pageSize: PAGE_SIZE, total: n });
    expect(SpendPage.safeParse(page(PAGE_SIZE)).success).toBe(true);
    expect(SpendPage.safeParse(page(PAGE_SIZE + 1)).success).toBe(false);
  });
});
