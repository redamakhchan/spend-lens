import { createHash } from 'node:crypto';
import { CATEGORIES, InvoiceLine } from '@spend-lens/shared';
import { describe, expect, it } from 'vitest';
import { BUSINESS_UNITS, CATALOG, DUPLICATE_VARIANTS } from './catalog';
import { toCsv } from './csv';
import { CURRENCY, DEFAULT_COUNT, formatCents, generateInvoiceLines, WINDOW } from './generate';

/** A supplier with yearly spend under this is in the long tail (the plan leaves the number open). */
const TAIL_YEARLY_THRESHOLD_CENTS = 5_000_00;

const toCents = (money: string) => {
  const [whole, frac] = money.split('.');
  return Number(whole) * 100 + Number(frac);
};

// Generated once and shared: the default size, as the CLI writes it.
const lines = generateInvoiceLines();

describe('generateInvoiceLines', () => {
  it('defaults to DEFAULT_COUNT lines', () => {
    expect(lines).toHaveLength(DEFAULT_COUNT);
  });

  it('is deterministic for a given seed', () => {
    expect(generateInvoiceLines({ seed: 7, count: 500 })).toEqual(generateInvoiceLines({ seed: 7, count: 500 }));
  });

  it('changes with the seed', () => {
    expect(generateInvoiceLines({ seed: 7, count: 500 })).not.toEqual(generateInvoiceLines({ seed: 8, count: 500 }));
  });

  it.each([1, 10, 150, 1_000])('returns exactly %i lines when asked', (count) => {
    expect(generateInvoiceLines({ count })).toHaveLength(count);
  });

  it('produces lines that all pass the shared InvoiceLine schema', () => {
    for (const l of lines) expect(InvoiceLine.safeParse(l).success, JSON.stringify(l)).toBe(true);
  });

  it('sets amount to quantity × unit price, in cents', () => {
    for (const l of lines) expect(toCents(l.amount)).toBe(toCents(l.unitPrice) * l.quantity);
  });

  it('uses one currency on every line', () => {
    expect(new Set(lines.map((l) => l.currency))).toEqual(new Set([CURRENCY]));
  });

  it('keeps dates inside the window and on weekdays', () => {
    for (const l of lines) {
      expect(l.date >= WINDOW.start && l.date <= WINDOW.end, l.date).toBe(true);
      const weekday = new Date(`${l.date}T00:00:00Z`).getUTCDay();
      expect([0, 6], l.date).not.toContain(weekday);
    }
  });

  it('returns lines sorted by date', () => {
    for (let i = 1; i < lines.length; i++) expect(lines[i - 1]!.date <= lines[i]!.date).toBe(true);
  });

  it('includes every catalog supplier and every duplicate-name variant', () => {
    const names = new Set(lines.map((l) => l.supplierName));
    for (const { major, mid, tail } of CATALOG) {
      for (const name of [...major, ...mid, ...tail]) expect(names, name).toContain(name);
    }
    for (const { name } of DUPLICATE_VARIANTS) expect(names, name).toContain(name);
  });

  it('only uses catalog suppliers, items and business units', () => {
    const catalogNames = new Set([
      ...CATALOG.flatMap((c) => [...c.major, ...c.mid, ...c.tail]),
      ...DUPLICATE_VARIANTS.map((v) => v.name),
    ]);
    const descriptions = new Set(CATALOG.flatMap((c) => c.items.map((i) => i.description)));
    for (const l of lines) {
      expect(catalogNames.has(l.supplierName), l.supplierName).toBe(true);
      expect(descriptions.has(l.description), l.description).toBe(true);
      expect(BUSINESS_UNITS).toContain(l.businessUnit);
    }
  });

  it('leaves between 3% and 8% of lines without a category', () => {
    const share = lines.filter((l) => l.category === null).length / lines.length;
    expect(share).toBeGreaterThanOrEqual(0.03);
    expect(share).toBeLessThanOrEqual(0.08);
  });

  it('uses all 10 categories', () => {
    const used = new Set(lines.map((l) => l.category).filter((c) => c !== null));
    expect([...used].sort()).toEqual([...CATEGORIES].sort());
  });

  it('has between 140 and 160 distinct supplier names', () => {
    const count = new Set(lines.map((l) => l.supplierName)).size;
    expect(count).toBeGreaterThanOrEqual(140);
    expect(count).toBeLessThanOrEqual(160);
  });

  it('includes the ACME trio used by the supplier cleanup tests', () => {
    const names = new Set(lines.map((l) => l.supplierName));
    for (const name of ['ACME Corp', 'Acme Corporation', 'ACME corp.']) expect(names).toContain(name);
  });

  it('has a long tail: at least 40% of suppliers spend under the tail threshold in the year', () => {
    const spend = new Map<string, number>();
    for (const l of lines) spend.set(l.supplierName, (spend.get(l.supplierName) ?? 0) + toCents(l.amount));
    const small = [...spend.values()].filter((cents) => cents < TAIL_YEARLY_THRESHOLD_CENTS).length;
    expect(small / spend.size).toBeGreaterThanOrEqual(0.4);
  });

  it('sells some items at several suppliers for different unit prices', () => {
    const prices = new Map<string, Set<string>>();
    for (const l of lines) prices.set(l.description, (prices.get(l.description) ?? new Set()).add(l.unitPrice));
    const multiPriced = [...prices.values()].filter((p) => p.size > 1).length;
    expect(multiPriced).toBeGreaterThanOrEqual(10);
  });

  // Fingerprint of the default output. If this fails and the generator change was
  // intended, update the hash in the same PR and say so in its description.
  it('matches the seed-42 fingerprint', () => {
    const hash = createHash('sha256').update(toCsv(lines)).digest('hex');
    expect(hash).toBe('82a2c0a5efb9bd4618692dc171f3f7b7e83e4ec1671b5f0d653f9cced4d80e51');
  });

  it('gives each supplier a single category when it has one', () => {
    const categoryOf = new Map<string, string>();
    for (const l of lines) {
      if (l.category === null) continue;
      const seen = categoryOf.get(l.supplierName);
      if (seen) expect(l.category, l.supplierName).toBe(seen);
      else categoryOf.set(l.supplierName, l.category);
    }
  });

  it('concentrates spend in a few suppliers', () => {
    const spend = new Map<string, number>();
    for (const l of lines) spend.set(l.supplierName, (spend.get(l.supplierName) ?? 0) + toCents(l.amount));
    const sorted = [...spend.values()].sort((a, b) => b - a);
    const total = sorted.reduce((a, b) => a + b, 0);
    const top20pc = sorted.slice(0, Math.ceil(sorted.length * 0.2)).reduce((a, b) => a + b, 0);
    expect(top20pc / total).toBeGreaterThan(0.6);
  });

  it.each([
    [{ seed: 1.5 }, /seed must be an integer/],
    [{ seed: Number.NaN }, /seed must be an integer/],
    [{ count: 0 }, /count must be a positive integer/],
    [{ count: -3 }, /count must be a positive integer/],
    [{ count: 2.5 }, /count must be a positive integer/],
  ])('rejects invalid options %o', (options, message) => {
    expect(() => generateInvoiceLines(options)).toThrow(message);
  });
});

describe('formatCents', () => {
  it.each([
    [0, '0.00'],
    [5, '0.05'],
    [99, '0.99'],
    [100, '1.00'],
    [123456, '1234.56'],
  ])('formats %i as %s', (cents, expected) => {
    expect(formatCents(cents)).toBe(expected);
  });

  it.each([-1, 1.5, Number.NaN, Number.MAX_SAFE_INTEGER + 1])('rejects %d', (cents) => {
    expect(() => formatCents(cents)).toThrow(/Invalid cents/);
  });
});
