import { describe, expect, it } from 'vitest';
import { CSV_REQUIRED_COLUMNS, ImportResult, InvoiceLineCsvRecord, MAX_IMPORT_ERRORS } from './import';
import { INVOICE_CSV_COLUMNS } from './invoice-line';

const record = {
  date: '2026-03-04',
  supplier_name: 'Brightline Media, LLC',
  description: 'Toner cartridge black',
  category: 'Office Supplies',
  quantity: '3',
  unit_price: '89.10',
  amount: '267.30',
  currency: 'USD',
  business_unit: 'Operations',
};

const issues = (input: unknown) =>
  InvoiceLineCsvRecord.safeParse(input).error?.issues.map((i) => ({ column: i.path.join('.'), message: i.message })) ??
  [];

describe('CSV_REQUIRED_COLUMNS', () => {
  it('lists every CSV column, in file order', () => {
    expect(CSV_REQUIRED_COLUMNS).toEqual([
      'date',
      'supplier_name',
      'description',
      'category',
      'quantity',
      'unit_price',
      'amount',
      'currency',
      'business_unit',
    ]);
  });
});

describe('InvoiceLineCsvRecord', () => {
  it('turns a CSV record into an InvoiceLine', () => {
    expect(InvoiceLineCsvRecord.parse(record)).toEqual({
      date: '2026-03-04',
      supplierName: 'Brightline Media, LLC',
      description: 'Toner cartridge black',
      category: 'Office Supplies',
      quantity: 3,
      unitPrice: '89.10',
      amount: '267.30',
      currency: 'USD',
      businessUnit: 'Operations',
    });
  });

  it('maps every CSV column to its InvoiceLine field', () => {
    const line = InvoiceLineCsvRecord.parse(record);
    for (const [column, field] of INVOICE_CSV_COLUMNS) {
      expect(String(line[field]), column).toBe(record[column]);
    }
  });

  it('reads an empty category as no category', () => {
    expect(InvoiceLineCsvRecord.parse({ ...record, category: '' }).category).toBeNull();
    expect(InvoiceLineCsvRecord.parse({ ...record, category: '  ' }).category).toBeNull();
  });

  it('trims fields and ignores extra columns', () => {
    const line = InvoiceLineCsvRecord.parse({ ...record, quantity: ' 3 ', supplier_name: ' ACME ', notes: 'x' });
    expect(line.quantity).toBe(3);
    expect(line.supplierName).toBe('ACME');
    expect(line).not.toHaveProperty('notes');
  });

  it.each([
    ['', 'Required'],
    ['-5', 'Expected a whole number greater than 0'],
    ['0', 'Expected a whole number greater than 0'],
    ['1.5', 'Expected a whole number greater than 0'],
    ['three', 'Expected a whole number greater than 0'],
    ['0x10', 'Expected a whole number greater than 0'],
    ['1e3', 'Expected a whole number greater than 0'],
  ])('rejects quantity %j with %j', (quantity, message) => {
    expect(issues({ ...record, quantity })).toEqual([{ column: 'quantity', message }]);
  });

  it('reports errors under CSV column names', () => {
    expect(issues({ ...record, supplier_name: '', unit_price: '89.1', business_unit: '' })).toEqual([
      { column: 'supplier_name', message: 'Required' },
      { column: 'unit_price', message: 'Expected a decimal with 2 places, e.g. 1234.50' },
      { column: 'business_unit', message: 'Required' },
    ]);
  });

  it('reports a wrong amount under the amount column', () => {
    expect(issues({ ...record, amount: '267.00' })).toEqual([
      { column: 'amount', message: 'Expected quantity × unit price = 267.30' },
    ]);
  });

  it('reports the two bad rows of the e2e fixture with the wording the UI test expects', () => {
    expect(issues({ ...record, date: '2026-13-05' })).toEqual([
      { column: 'date', message: expect.stringMatching(/valid date/i) },
    ]);
    expect(issues({ ...record, quantity: '-5' })).toEqual([
      { column: 'quantity', message: expect.stringMatching(/greater than 0/i) },
    ]);
  });
});

describe('ImportResult', () => {
  const result = { importId: 1, imported: 98, rejected: 2, errors: [], errorsTruncated: false };

  it('accepts a result, with a null importId when nothing was imported', () => {
    expect(ImportResult.parse(result)).toEqual(result);
    expect(ImportResult.parse({ ...result, importId: null, imported: 0 }).importId).toBeNull();
  });

  it('caps the error list and refuses the header row as an error row', () => {
    const error = { row: 2, column: 'date', message: 'x' };
    expect(ImportResult.safeParse({ ...result, errors: Array(MAX_IMPORT_ERRORS).fill(error) }).success).toBe(true);
    expect(ImportResult.safeParse({ ...result, errors: Array(MAX_IMPORT_ERRORS + 1).fill(error) }).success).toBe(false);
    expect(ImportResult.safeParse({ ...result, errors: [{ ...error, row: 1 }] }).success).toBe(false);
  });
});
