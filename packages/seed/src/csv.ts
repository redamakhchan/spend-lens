import { INVOICE_CSV_COLUMNS, type InvoiceLine } from '@spend-lens/shared';

/** RFC 4180 CSV with a header row; a missing category is an empty field. */
export function toCsv(lines: readonly InvoiceLine[]): string {
  const header = INVOICE_CSV_COLUMNS.map(([column]) => column).join(',');
  const rows = lines.map((line) =>
    INVOICE_CSV_COLUMNS.map(([, field]) => escapeField(String(line[field] ?? ''))).join(','),
  );
  return [header, ...rows].join('\n') + '\n';
}

function escapeField(value: string): string {
  return /[",\r\n]/.test(value) ? `"${value.replaceAll('"', '""')}"` : value;
}
