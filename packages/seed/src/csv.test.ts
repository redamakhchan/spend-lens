import { INVOICE_CSV_COLUMNS, type InvoiceLine } from '@spend-lens/shared';
import { describe, expect, it } from 'vitest';
import { toCsv } from './csv';

const line = (overrides: Partial<InvoiceLine> = {}): InvoiceLine => ({
  date: '2026-03-04',
  supplierName: 'ACME Corp',
  description: 'Toner cartridge black',
  category: 'Office Supplies',
  quantity: 3,
  unitPrice: '89.00',
  amount: '267.00',
  currency: 'USD',
  businessUnit: 'Operations',
  ...overrides,
});

const HEADER = 'date,supplier_name,description,category,quantity,unit_price,amount,currency,business_unit';

describe('toCsv', () => {
  it('writes the header in the shared column order', () => {
    expect(HEADER).toBe(INVOICE_CSV_COLUMNS.map(([c]) => c).join(','));
    expect(toCsv([])).toBe(`${HEADER}\n`);
  });

  it('writes one row per line, in column order, ending with a newline', () => {
    expect(toCsv([line(), line({ quantity: 1, amount: '89.00' })])).toBe(
      [
        HEADER,
        '2026-03-04,ACME Corp,Toner cartridge black,Office Supplies,3,89.00,267.00,USD,Operations',
        '2026-03-04,ACME Corp,Toner cartridge black,Office Supplies,1,89.00,89.00,USD,Operations',
      ].join('\n') + '\n',
    );
  });

  it('writes a null category as an empty field', () => {
    const [, row] = toCsv([line({ category: null })]).split('\n');
    expect(row?.split(',')[3]).toBe('');
  });

  it('quotes fields with commas, quotes or line breaks (RFC 4180)', () => {
    const csv = toCsv([
      line({
        supplierName: 'Brightline Media, LLC',
        description: 'Monitor 27" with "stand"',
        businessUnit: 'R&D\nlab',
      }),
    ]);
    expect(csv).toContain(',"Brightline Media, LLC",');
    expect(csv).toContain(',"Monitor 27"" with ""stand""",');
    expect(csv).toContain(',"R&D\nlab"\n');
  });

  it('quotes a field containing a carriage return', () => {
    expect(toCsv([line({ description: 'a\rb' })])).toContain(',"a\rb",');
  });

  it('leaves plain fields unquoted', () => {
    expect(toCsv([line({ businessUnit: 'R&D' })])).not.toContain('"');
  });
});
