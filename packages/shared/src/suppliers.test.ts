import { describe, expect, it } from 'vitest';
import {
  groupSuppliers,
  MAX_MERGE_NAMES,
  supplierKey,
  SupplierGroups,
  SupplierMerge,
  SupplierMergeRequest,
  type SupplierCurrencyRow,
} from './suppliers';

describe('supplierKey', () => {
  it.each([
    [['ACME Corp', 'Acme Corporation', 'ACME corp.', 'acme'], 'acme'],
    [['BlueRiver Software LLC', 'BlueRiver Software L.L.C.', 'Blueriver Software'], 'blueriversoftware'],
    [['Atlas Facility Services SARL', 'ATLAS FACILITY SERVICES S.A.R.L.'], 'atlasfacilityservices'],
    [['Harrow & Finch LLP', 'Harrow and Finch LLP'], 'harrowandfinchllp'],
    [['Brightline Media, LLC', 'Brightline Media'], 'brightlinemedia'],
    [['Cloud Nine Platforms Inc.', 'Cloudnine Platforms Inc.'], 'cloudnineplatforms'],
    [['Société Générale SA', 'Societe Generale SA'], 'societegeneralesa'],
    [['Papyrus Office Supply Ltd', 'Papyrus Office Supply Limited', 'Papyrus Office Supply'], 'papyrusofficesupply'],
  ])('groups %j as %j', (names, key) => {
    for (const name of names) expect(supplierKey(name)).toBe(key);
  });

  it('drops several suffixes from the end, but only from the end', () => {
    expect(supplierKey('Foo Co Ltd')).toBe('foo');
    expect(supplierKey('Inc Media Group')).toBe('incmediagroup');
    expect(supplierKey('Corporate Travel Co')).toBe('corporatetravel');
  });

  it('never strips a name down to nothing', () => {
    expect(supplierKey('Co')).toBe('co');
    expect(supplierKey('Inc.')).toBe('inc');
    expect(supplierKey('...')).toBe('...');
  });

  it('keeps names apart that differ in a real word', () => {
    expect(supplierKey('Greenleaf Cleaning Services')).not.toBe(supplierKey('Greenleaf Cleaning'));
    expect(supplierKey('Meridian Consulting Group')).not.toBe(supplierKey('Meridian Consluting Group'));
  });
});

describe('groupSuppliers', () => {
  const row = (name: string, lines: number, amount: string, currency = 'USD'): SupplierCurrencyRow => ({
    name,
    currency,
    amount,
    lines,
  });

  it('groups names by key, suggests the one with most lines, and lists it first', () => {
    const result = groupSuppliers([
      row('Acme Corporation', 2, '2400.00'),
      row('ACME Corp', 3, '3000.00'),
      row('ACME corp.', 1, '150.00'),
      row('Northwind Traders', 2, '4000.00'),
    ]);
    expect(result.suppliers).toBe(4);
    expect(result.groups).toEqual([
      {
        key: 'acme',
        suggested: 'ACME Corp',
        lines: 6,
        names: [
          { name: 'ACME Corp', lines: 3, amounts: [{ currency: 'USD', amount: '3000.00', lines: 3 }] },
          { name: 'Acme Corporation', lines: 2, amounts: [{ currency: 'USD', amount: '2400.00', lines: 2 }] },
          { name: 'ACME corp.', lines: 1, amounts: [{ currency: 'USD', amount: '150.00', lines: 1 }] },
        ],
      },
    ]);
    expect(SupplierGroups.parse(result)).toEqual(result);
  });

  it('breaks a tie in lines by spend, then by name', () => {
    const bySpend = groupSuppliers([row('VERTEX COMPUTING INC', 1, '1800.00'), row('Vertex Computing Inc.', 1, '2000.00')]);
    expect(bySpend.groups[0]!.suggested).toBe('Vertex Computing Inc.');

    const byName = groupSuppliers([row('acme', 1, '5.00'), row('ACME', 1, '5.00')]);
    expect(byName.groups[0]!.suggested).toBe('ACME');
  });

  it('keeps amounts per currency and compares spend in the main currency only', () => {
    const result = groupSuppliers([
      row('Acme', 2, '10.00', 'USD'),
      row('Acme', 1, '9999.00', 'EUR'),
      row('ACME Inc', 1, '50.00', 'USD'),
      row('ACME Inc', 2, '1.00', 'EUR'),
    ]);
    const [group] = result.groups;
    // Both names have 3 lines. The main currency is the one with most lines: USD 3, EUR 3, a tie
    // broken alphabetically, so EUR. Spend is compared in EUR only: Acme 9,999 beats ACME Inc 1.
    expect(group!.suggested).toBe('Acme');
    expect(group!.names[0]!.amounts).toEqual([
      { currency: 'EUR', amount: '9999.00', lines: 1 },
      { currency: 'USD', amount: '10.00', lines: 2 },
    ]);
  });

  it('adds up several rows of one name and currency exactly', () => {
    const result = groupSuppliers([row('Acme', 1, '0.10'), row('Acme', 1, '0.20'), row('ACME', 1, '1.00')]);
    expect(result.groups[0]!.names.find((n) => n.name === 'Acme')!.amounts).toEqual([
      { currency: 'USD', amount: '0.30', lines: 2 },
    ]);
  });

  it('leaves out single names and orders groups by lines', () => {
    const result = groupSuppliers([
      row('Solo Ltd', 50, '1.00'),
      row('Small', 1, '1.00'),
      row('Small Ltd', 1, '1.00'),
      row('Big', 5, '1.00'),
      row('BIG Inc', 5, '1.00'),
    ]);
    expect(result.groups.map((g) => g.key)).toEqual(['big', 'small']);
    expect(result.suppliers).toBe(5);
  });

  it('returns no groups for no rows', () => {
    expect(groupSuppliers([])).toEqual({ groups: [], suppliers: 0 });
  });
});

describe('SupplierMergeRequest', () => {
  it('accepts 2 or more different names with `into` among them', () => {
    const req = { names: ['ACME Corp', 'Acme Corporation'], into: 'ACME Corp' };
    expect(SupplierMergeRequest.parse(req)).toEqual(req);
  });

  it.each([
    [{ names: ['ACME Corp'], into: 'ACME Corp' }, /names: Choose at least 2 names/],
    [{ names: ['ACME Corp', 'ACME Corp'], into: 'ACME Corp' }, /names: Names must be different/],
    [{ names: ['ACME Corp', 'Acme Corporation'], into: 'Other' }, /into: Must be one of the names/],
    [{ names: ['ACME Corp', ''], into: 'ACME Corp' }, /names\.1: Required/],
    [{ names: Array.from({ length: MAX_MERGE_NAMES + 1 }, (_, i) => `S${i}`), into: 'S0' }, /At most 50 names/],
  ])('refuses %j', (req, message) => {
    const result = SupplierMergeRequest.safeParse(req);
    expect(result.success).toBe(false);
    const text = result.error!.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ');
    expect(text).toMatch(message);
  });

  it('reports a bad name list once, not again as a missing `into`', () => {
    const result = SupplierMergeRequest.safeParse({ names: ['Only'], into: 'Other' });
    expect(result.error!.issues).toHaveLength(1);
  });
});

describe('SupplierMerge', () => {
  it('accepts a merge record with a timestamp', () => {
    const merge = { id: 1, into: 'ACME Corp', names: ['ACME Corp', 'Acme Corporation'], lines: 5, createdAt: '2026-12-22T10:00:00.000Z' };
    expect(SupplierMerge.parse(merge)).toEqual(merge);
    expect(SupplierMerge.safeParse({ ...merge, createdAt: 'yesterday' }).success).toBe(false);
  });
});
