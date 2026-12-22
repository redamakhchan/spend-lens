import { CsvError, parse } from 'csv-parse/sync';
import {
  CSV_REQUIRED_COLUMNS,
  type ImportRowError,
  type InvoiceLine,
  InvoiceLineCsvRecord,
  MAX_IMPORT_ERRORS,
} from '@spend-lens/shared';

export type ParseResult =
  | { ok: false; message: string }
  | {
      ok: true;
      lines: InvoiceLine[];
      rejected: number;
      errors: ImportRowError[];
      errorsTruncated: boolean;
    };

/**
 * Parses and validates an invoice-lines CSV. The whole file is refused (ok: false) when it
 * can't be read as a table with the required columns; otherwise each row is valid or listed
 * with its reasons. Rows are numbered as in a spreadsheet: the header is row 1.
 */
export function parseInvoiceCsv(bytes: Uint8Array): ParseResult {
  let text: string;
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    return { ok: false, message: 'The file is not UTF-8 text. Save it as "CSV UTF-8" and try again.' };
  }
  if (text.replace(/^\uFEFF/, '').trim() === '') return { ok: false, message: 'The file is empty.' };

  let records: string[][];
  try {
    records = parse(text, { bom: true, relax_column_count: true });
  } catch (err) {
    if (err instanceof CsvError) {
      const line = (err as CsvError & { lines?: number }).lines;
      return { ok: false, message: `The CSV could not be read${line ? ` (line ${line})` : ''}: ${err.message}` };
    }
    throw err;
  }

  const [rawHeader = [], ...rows] = records;
  const header = rawHeader.map((name) => name.trim());

  const duplicates = [...new Set(header.filter((name, i) => name !== '' && header.indexOf(name) !== i))];
  if (duplicates.length > 0) return { ok: false, message: `Duplicate columns: ${duplicates.join(', ')}.` };

  const missing = CSV_REQUIRED_COLUMNS.filter((column) => !header.includes(column));
  if (missing.length > 0) {
    return {
      ok: false,
      message: `Missing columns: ${missing.join(', ')}. Expected a header row with: ${CSV_REQUIRED_COLUMNS.join(', ')}.`,
    };
  }

  const lines: InvoiceLine[] = [];
  const errors: ImportRowError[] = [];
  let rejected = 0;
  let errorsTruncated = false;
  const addError = (error: ImportRowError) => {
    if (errors.length < MAX_IMPORT_ERRORS) errors.push(error);
    else errorsTruncated = true;
  };

  rows.forEach((fields, index) => {
    const row = index + 2;
    if (fields.length === 1 && fields[0]!.trim() === '') return; // blank line

    if (fields.length !== header.length) {
      rejected++;
      addError({ row, column: '', message: `Expected ${header.length} fields, found ${fields.length}` });
      return;
    }

    const record = Object.fromEntries(header.map((name, i) => [name, fields[i]!]));
    const result = InvoiceLineCsvRecord.safeParse(record);
    if (result.success) {
      lines.push(result.data);
      return;
    }
    rejected++;
    for (const issue of result.error.issues) {
      addError({ row, column: String(issue.path[0] ?? ''), message: issue.message });
    }
  });

  return { ok: true, lines, rejected, errors, errorsTruncated };
}
