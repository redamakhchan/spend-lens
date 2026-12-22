import { CSV_REQUIRED_COLUMNS, MAX_IMPORT_ERRORS } from '@spend-lens/shared';
import { describe, expect, it } from 'vitest';
import { parseInvoiceCsv } from './parse';

const HEADER = CSV_REQUIRED_COLUMNS.join(',');
const ROW = '2026-03-04,ACME Corp,Toner cartridge black,Office Supplies,3,89.10,267.30,USD,Operations';
const bytes = (text: string) => new TextEncoder().encode(text);
const parseText = (text: string) => parseInvoiceCsv(bytes(text));

const ok = (text: string) => {
  const result = parseText(text);
  if (!result.ok) throw new Error(`expected ok, got: ${result.message}`);
  return result;
};
const refused = (text: string | Uint8Array) => {
  const result = typeof text === 'string' ? parseText(text) : parseInvoiceCsv(text);
  if (result.ok) throw new Error('expected the file to be refused');
  return result.message;
};

describe('parseInvoiceCsv', () => {
  it('reads valid rows into invoice lines', () => {
    const result = ok(`${HEADER}\n${ROW}\n${ROW.replace('Office Supplies', '')}\n`);
    expect(result.rejected).toBe(0);
    expect(result.errors).toEqual([]);
    expect(result.lines).toHaveLength(2);
    expect(result.lines[0]).toEqual({
      date: '2026-03-04',
      supplierName: 'ACME Corp',
      description: 'Toner cartridge black',
      category: 'Office Supplies',
      quantity: 3,
      unitPrice: '89.10',
      amount: '267.30',
      currency: 'USD',
      businessUnit: 'Operations',
    });
    expect(result.lines[1]!.category).toBeNull();
  });

  it('numbers rejected rows as a spreadsheet does and names the CSV column', () => {
    const result = ok(`${HEADER}\n${ROW}\n${ROW.replace('2026-03-04', '2026-13-05')}\n${ROW.replace(',3,', ',-3,')}\n`);
    expect(result.lines).toHaveLength(1);
    expect(result.rejected).toBe(2);
    expect(result.errors).toEqual([
      { row: 3, column: 'date', message: 'Expected a valid date (YYYY-MM-DD)' },
      { row: 4, column: 'quantity', message: 'Expected a whole number greater than 0' },
    ]);
  });

  it('lists every problem in a row but counts the row once', () => {
    const result = ok(`${HEADER}\n${ROW.replace('ACME Corp', '').replace('USD', 'usd')}\n`);
    expect(result.rejected).toBe(1);
    expect(result.errors.map((e) => [e.row, e.column])).toEqual([
      [2, 'supplier_name'],
      [2, 'currency'],
    ]);
  });

  it('keeps row numbers aligned when the file has blank lines', () => {
    const result = ok(`${HEADER}\n${ROW}\n\n${ROW.replace('USD', 'usd')}\n`);
    expect(result.lines).toHaveLength(1);
    expect(result.errors).toEqual([{ row: 4, column: 'currency', message: 'Expected a 3-letter ISO 4217 code' }]);
  });

  it('rejects a row with the wrong number of fields', () => {
    const result = ok(`${HEADER}\n${ROW},extra\n2026-03-04,ACME Corp\n`);
    expect(result.rejected).toBe(2);
    expect(result.errors).toEqual([
      { row: 2, column: '', message: 'Expected 9 fields, found 10' },
      { row: 3, column: '', message: 'Expected 9 fields, found 2' },
    ]);
  });

  it('reads quoted fields with commas, quotes and line breaks', () => {
    const result = ok(`${HEADER}\n2026-03-04,"Brightline Media, LLC","Monitor 27"" with\nstand",,1,10.00,10.00,USD,R&D\n`);
    expect(result.lines[0]).toMatchObject({ supplierName: 'Brightline Media, LLC', description: 'Monitor 27" with\nstand' });
  });

  it('accepts columns in any order, extra columns, padded header names, a BOM and CRLF line ends', () => {
    const columns = [...CSV_REQUIRED_COLUMNS].reverse();
    const values = ROW.split(',').reverse();
    const result = ok(`\uFEFF ${columns.join(' , ')} ,notes\r\n${values.join(',')},hello\r\n`);
    expect(result.errors).toEqual([]);
    expect(result.lines).toHaveLength(1);
    expect(result.lines[0]!.supplierName).toBe('ACME Corp');
  });

  it(`lists at most ${MAX_IMPORT_ERRORS} errors and says the list was cut`, () => {
    const bad = ROW.replace('USD', 'usd');
    const result = ok(`${HEADER}\n${Array(MAX_IMPORT_ERRORS + 50).fill(bad).join('\n')}\n`);
    expect(result.rejected).toBe(MAX_IMPORT_ERRORS + 50);
    expect(result.errors).toHaveLength(MAX_IMPORT_ERRORS);
    expect(result.errorsTruncated).toBe(true);
  });

  it('does not mark the list as cut at exactly the limit', () => {
    const bad = ROW.replace('USD', 'usd');
    expect(ok(`${HEADER}\n${Array(MAX_IMPORT_ERRORS).fill(bad).join('\n')}\n`).errorsTruncated).toBe(false);
  });

  it('returns no lines and no errors for a header-only file', () => {
    expect(ok(`${HEADER}\n`)).toEqual({ ok: true, lines: [], rejected: 0, errors: [], errorsTruncated: false });
  });

  describe('refuses the whole file', () => {
    it.each(['', '   \n\n', '\uFEFF'])('when it is empty (%j)', (text) => {
      expect(refused(text)).toBe('The file is empty.');
    });

    it('when required columns are missing, naming them', () => {
      expect(refused(`date,supplier_name\n2026-03-04,ACME\n`)).toMatch(
        /^Missing columns: description, category, quantity, unit_price, amount, currency, business_unit\./,
      );
    });

    it('when a column appears twice', () => {
      expect(refused(`${HEADER},date\n`)).toBe('Duplicate columns: date.');
    });

    it('when the CSV is malformed, with the line', () => {
      expect(refused(`${HEADER}\n2026-03-04,"ACME,Toner\n`)).toMatch(/^The CSV could not be read \(line 2\)/);
    });

    it('when it is not UTF-8 text', () => {
      expect(refused(new Uint8Array([0x64, 0x61, 0xff, 0xfe, 0x0a]))).toMatch(/not UTF-8/);
    });
  });
});
