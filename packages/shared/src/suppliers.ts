import { z } from 'zod';
import { centsToMoney, InvoiceLineFields, moneyToCents, type CurrencyCode } from './invoice-line';
import { CurrencyTotal, type MoneySum } from './overview';

/** Legal-form words dropped from the end of a name before comparing. */
export const LEGAL_SUFFIXES = [
  'inc',
  'incorporated',
  'corp',
  'corporation',
  'co',
  'company',
  'ltd',
  'limited',
  'llc',
  'sarl',
  'gmbh',
  'plc',
] as const;
const SUFFIXES: ReadonlySet<string> = new Set(LEGAL_SUFFIXES);

/**
 * The grouping key: names with the same key are suggested as duplicates.
 * Lowercase, accents dropped, "&" read as "and", punctuation stripped (so "L.L.C." is "llc"),
 * legal suffixes dropped from the end (never the whole name), spaces ignored.
 *
 *   "ACME Corp", "Acme Corporation", "ACME corp."  → "acme"
 *   "Harrow & Finch LLP", "Harrow and Finch LLP"   → "harrowandfinchllp"
 *   "Cloud Nine Platforms Inc.", "Cloudnine Platforms Inc." → "cloudnineplatforms"
 */
export function supplierKey(name: string): string {
  const words = name
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/[^\p{L}\p{N}\s]/gu, '')
    .split(/\s+/)
    .filter(Boolean);
  while (words.length > 1 && SUFFIXES.has(words.at(-1)!)) words.pop();
  // A name made only of punctuation keeps its own (lowercased) spelling as its key.
  return words.length > 0 ? words.join('') : name.trim().toLowerCase();
}

const count = z.number().int().nonnegative();

export const SupplierName = InvoiceLineFields.supplierName;

export const SupplierNameTotal = z.object({
  name: SupplierName,
  lines: count,
  /** Per currency, largest first: amounts in different currencies are never added. */
  amounts: z.array(CurrencyTotal),
});
export type SupplierNameTotal = z.infer<typeof SupplierNameTotal>;

export const SupplierGroup = z.object({
  key: z.string(),
  /** The name to keep by default: most lines, then most spend, then alphabetical. */
  suggested: SupplierName,
  lines: count,
  /** At least 2; the suggested name first, then in the same order. */
  names: z.array(SupplierNameTotal).min(2),
});
export type SupplierGroup = z.infer<typeof SupplierGroup>;

export const SupplierGroups = z.object({
  /** Most lines first. */
  groups: z.array(SupplierGroup),
  /** Distinct supplier names checked; 0 means there are no invoice lines. */
  suppliers: count,
});
export type SupplierGroups = z.infer<typeof SupplierGroups>;

/** One row of the aggregate the API reads: a name's lines and spend in one currency. */
export interface SupplierCurrencyRow {
  name: string;
  currency: CurrencyCode;
  amount: MoneySum;
  lines: number;
}

/**
 * Groups aggregate rows by supplierKey. Pure, so it is tested without a database.
 * Only keys with two or more different names become groups.
 */
interface NameEntry {
  name: string;
  lines: number;
  amounts: Map<CurrencyCode, { cents: bigint; lines: number }>;
}

export function groupSuppliers(rows: SupplierCurrencyRow[]): SupplierGroups {
  const byName = new Map<string, NameEntry>();
  for (const row of rows) {
    const entry = byName.get(row.name) ?? { name: row.name, lines: 0, amounts: new Map() };
    entry.lines += row.lines;
    const amount = entry.amounts.get(row.currency) ?? { cents: 0n, lines: 0 };
    entry.amounts.set(row.currency, { cents: amount.cents + moneyToCents(row.amount), lines: amount.lines + row.lines });
    byName.set(row.name, entry);
  }

  const byKey = new Map<string, NameEntry[]>();
  for (const entry of byName.values()) {
    const key = supplierKey(entry.name);
    byKey.set(key, [...(byKey.get(key) ?? []), entry]);
  }

  const groups: SupplierGroup[] = [];
  for (const [key, entries] of byKey) {
    if (entries.length < 2) continue;
    // Spend breaks ties in the group's main currency (most lines), so currencies are never mixed.
    const main = mainCurrency(entries.flatMap((e) => [...e.amounts]));
    const spend = (e: NameEntry) => e.amounts.get(main)?.cents ?? 0n;
    entries.sort((a, b) => b.lines - a.lines || compareBigint(spend(b), spend(a)) || (a.name < b.name ? -1 : 1));

    groups.push({
      key,
      suggested: entries[0]!.name,
      lines: entries.reduce((sum, e) => sum + e.lines, 0),
      names: entries.map((e) => ({
        name: e.name,
        lines: e.lines,
        amounts: [...e.amounts]
          .sort(([ca, a], [cb, b]) => compareBigint(b.cents, a.cents) || (ca < cb ? -1 : 1))
          .map(([currency, a]) => ({ currency, amount: centsToMoney(a.cents), lines: a.lines })),
      })),
    });
  }
  groups.sort((a, b) => b.lines - a.lines || (a.key < b.key ? -1 : 1));
  return { groups, suppliers: byName.size };
}

function mainCurrency(amounts: [CurrencyCode, { lines: number }][]): CurrencyCode {
  const lines = new Map<CurrencyCode, number>();
  for (const [currency, a] of amounts) lines.set(currency, (lines.get(currency) ?? 0) + a.lines);
  return [...lines].sort(([ca, a], [cb, b]) => b - a || (ca < cb ? -1 : 1))[0]![0];
}

const compareBigint = (a: bigint, b: bigint) => (a > b ? 1 : a < b ? -1 : 0);

export const MAX_MERGE_NAMES = 50;
export const RECENT_MERGES = 20;

/** POST /supplier-merges: rewrite every line of `names` to `into`. */
export const SupplierMergeRequest = z
  .object({
    names: z
      .array(SupplierName)
      .min(2, { error: 'Choose at least 2 names' })
      .max(MAX_MERGE_NAMES, { error: `At most ${MAX_MERGE_NAMES} names` })
      .refine((names) => new Set(names).size === names.length, { error: 'Names must be different' }),
    into: SupplierName,
  })
  .refine((req) => req.names.includes(req.into), {
    error: 'Must be one of the names',
    path: ['into'],
    // Only when every field is valid, so a bad name list is reported once.
    when: (payload) => payload.issues.length === 0,
  });
export type SupplierMergeRequest = z.infer<typeof SupplierMergeRequest>;

/** POST /supplier-merges/:id/undo path parameters. */
export const SupplierMergeParams = z.object({ id: z.coerce.number().int().positive().max(2_147_483_647) });
export type SupplierMergeParams = z.infer<typeof SupplierMergeParams>;

export const SupplierMerge = z.object({
  id: z.number().int().positive(),
  into: SupplierName,
  /** Every name merged, `into` included. */
  names: z.array(SupplierName).min(2),
  /** Lines rewritten (or, after an undo, restored). */
  lines: count,
  createdAt: z.iso.datetime({ offset: true }),
});
export type SupplierMerge = z.infer<typeof SupplierMerge>;

export const SupplierMerges = z.object({
  /** Newest first, at most RECENT_MERGES. */
  merges: z.array(SupplierMerge).max(RECENT_MERGES),
});
export type SupplierMerges = z.infer<typeof SupplierMerges>;
