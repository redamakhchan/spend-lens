import { describe, expect, it } from 'vitest';
import { amountMismatch, centsToMoney, InvoiceLine, Money, moneyToCents } from './invoice-line';

const valid: InvoiceLine = {
  date: '2026-03-04',
  supplierName: 'ACME Corp',
  description: 'Toner cartridge black',
  category: 'Office Supplies',
  quantity: 3,
  unitPrice: '89.10',
  amount: '267.30',
  currency: 'USD',
  businessUnit: 'Operations',
};

const issues = (input: unknown) =>
  InvoiceLine.safeParse(input).error?.issues.map((i) => ({ path: i.path.join('.'), message: i.message })) ?? [];

describe('InvoiceLine', () => {
  it('accepts a valid line, with or without a category', () => {
    expect(InvoiceLine.parse(valid)).toEqual(valid);
    expect(InvoiceLine.parse({ ...valid, category: null }).category).toBeNull();
  });

  it('rejects an amount that is not quantity × unit price, naming the expected amount', () => {
    expect(issues({ ...valid, amount: '267.31' })).toEqual([
      { path: 'amount', message: 'Expected quantity × unit price = 267.30' },
    ]);
  });

  it('compares amounts in exact cents, without float drift', () => {
    // 0.1 × 3 in floats is 0.30000000000000004.
    expect(issues({ ...valid, quantity: 3, unitPrice: '0.10', amount: '0.30' })).toEqual([]);
  });

  it('skips the amount check when a field is already invalid, so each problem is reported once', () => {
    expect(issues({ ...valid, quantity: -3 })).toEqual([
      { path: 'quantity', message: 'Expected a whole number greater than 0' },
    ]);
  });

  it.each([
    ['date', '2026-13-05', 'Expected a valid date (YYYY-MM-DD)'],
    ['date', '2026-02-29', 'Expected a valid date (YYYY-MM-DD)'],
    ['date', '04/03/2026', 'Expected a valid date (YYYY-MM-DD)'],
    ['supplierName', '   ', 'Required'],
    ['supplierName', 'x'.repeat(201), 'At most 200 characters'],
    ['description', '', 'Required'],
    ['businessUnit', '', 'Required'],
    ['quantity', 0, 'Expected a whole number greater than 0'],
    ['quantity', 1.5, 'Expected a whole number greater than 0'],
    ['quantity', 1_000_001, 'At most 1,000,000'],
    ['unitPrice', '89.1', 'Expected a decimal with 2 places, e.g. 1234.50'],
    ['unitPrice', '-89.10', 'Expected a decimal with 2 places, e.g. 1234.50'],
    ['amount', '1234567890123.00', 'Expected a decimal with 2 places, e.g. 1234.50'],
    ['currency', 'usd', 'Expected a 3-letter ISO 4217 code'],
    ['category', 'Snacks', expect.stringMatching(/^Expected one of: IT Hardware, .*Raw Materials$/)],
  ])('rejects %s = %j', (field, value, message) => {
    expect(issues({ ...valid, [field]: value })).toEqual([{ path: field, message }]);
  });

  it('trims text fields', () => {
    expect(InvoiceLine.parse({ ...valid, supplierName: '  ACME Corp  ' }).supplierName).toBe('ACME Corp');
  });
});

describe('money helpers', () => {
  it.each(['0.00', '0.05', '12.30', '999999999999.99'])('round-trips %s through cents', (money) => {
    expect(centsToMoney(moneyToCents(Money.parse(money)))).toBe(money);
  });

  it('returns null when the amount matches, else the expected amount', () => {
    expect(amountMismatch(4, '2.50', '10.00')).toBeNull();
    expect(amountMismatch(4, '2.50', '10.01')).toBe('10.00');
  });

  it('stays exact beyond Number.MAX_SAFE_INTEGER cents', () => {
    expect(amountMismatch(1_000_000, '999999999.99', '999999999990000.00')).toBeNull();
  });
});
