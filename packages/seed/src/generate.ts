import type { Category, InvoiceLine } from '@spend-lens/shared';
import { BUSINESS_UNITS, CATALOG, DUPLICATE_VARIANTS, USUAL_BUYER, type Item } from './catalog';
import { createRng, type Rng } from './random';

export const DEFAULT_SEED = 42;
export const DEFAULT_COUNT = 20_000;
export const CURRENCY = 'USD';
/** Fixed window, so the data never depends on today's date. */
export const WINDOW = { start: '2026-01-01', end: '2026-12-31' } as const;
export const UNCATEGORIZED_RATE = 0.05;
/** Tail suppliers only buy items at or under this list price. */
export const TAIL_ITEM_MAX_PRICE = 200;

export interface GenerateOptions {
  seed?: number;
  count?: number;
}

type Tier = 'major' | 'mid' | 'tail';

interface Supplier {
  name: string;
  category: Category;
  tier: Tier;
  /** Multiplies each item's list price, so the same item costs more at some suppliers. */
  priceFactor: number;
  items: Item[];
  /** Share of the non-tail lines (major and mid only). */
  weight: number;
  /** Exact number of lines (tail only). */
  tailLines: number;
}

const DAY_MS = 86_400_000;
const WINDOW_START_MS = Date.parse(`${WINDOW.start}T00:00:00Z`);
const WINDOW_DAYS = (Date.parse(`${WINDOW.end}T00:00:00Z`) - WINDOW_START_MS) / DAY_MS + 1;

export function generateInvoiceLines({ seed = DEFAULT_SEED, count = DEFAULT_COUNT }: GenerateOptions = {}): InvoiceLine[] {
  if (!Number.isInteger(seed)) throw new Error(`seed must be an integer, got ${seed}`);
  if (!Number.isInteger(count) || count < 1) throw new Error(`count must be a positive integer, got ${count}`);

  const rng = createRng(seed);
  const suppliers = buildSuppliers(rng);

  // Every supplier name appears at least once, tail suppliers get their few lines,
  // and the rest is shared out by weight among major and mid suppliers.
  let assignments: Supplier[] = [...suppliers];
  for (const s of suppliers) {
    for (let i = 1; i < s.tailLines; i++) assignments.push(s);
  }
  if (assignments.length > count) {
    assignments = rng.shuffle(assignments).slice(0, count);
  } else {
    const weighted = suppliers.filter((s) => s.weight > 0);
    while (assignments.length < count) assignments.push(rng.weighted(weighted, (s) => s.weight));
  }

  const lines = assignments.map((supplier) => makeLine(rng, supplier));
  // Stable sort: same-day lines keep their generated order.
  return lines.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
}

function buildSuppliers(rng: Rng): Supplier[] {
  const byName = new Map<string, Supplier>();

  for (const { category, major, mid, tail, items } of CATALOG) {
    const cheapItems = items.filter((i) => i.basePrice <= TAIL_ITEM_MAX_PRICE);
    const add = (name: string, tier: Tier) => {
      if (byName.has(name)) throw new Error(`Duplicate supplier in catalog: ${name}`);
      byName.set(name, {
        name,
        category,
        tier,
        priceFactor: tier === 'tail' ? rng.float(1.0, 1.35) : rng.float(0.85, 1.25),
        items:
          tier === 'major' ? items : tier === 'mid' ? rng.shuffle(items).slice(0, rng.int(3, 5)) : rng.shuffle(cheapItems).slice(0, 2),
        weight: tier === 'major' ? rng.float(40, 100) : tier === 'mid' ? rng.float(8, 16) : 0,
        tailLines: tier === 'tail' ? rng.int(2, 10) : 0,
      });
    };
    major.forEach((n) => add(n, 'major'));
    mid.forEach((n) => add(n, 'mid'));
    tail.forEach((n) => add(n, 'tail'));
  }

  const variants = DUPLICATE_VARIANTS.map(({ name, of }): Supplier => {
    const base = byName.get(of);
    if (!base) throw new Error(`Variant "${name}" points at unknown supplier "${of}"`);
    if (byName.has(name)) throw new Error(`Variant "${name}" is already a catalog supplier`);
    return {
      ...base,
      name,
      weight: base.weight * 0.12,
      tailLines: base.tier === 'tail' ? rng.int(1, 4) : 0,
    };
  });

  return [...byName.values(), ...variants];
}

function makeLine(rng: Rng, supplier: Supplier): InvoiceLine {
  const item = rng.pick(supplier.items);
  const quantity =
    supplier.tier === 'tail'
      ? rng.int(item.minQty, Math.min(item.maxQty, item.minQty + 1))
      : rng.int(item.minQty, item.maxQty);
  const unitCents = Math.round(item.basePrice * 100 * supplier.priceFactor);

  return {
    date: randomWeekday(rng),
    supplierName: supplier.name,
    description: item.description,
    category: rng.chance(UNCATEGORIZED_RATE) ? null : supplier.category,
    quantity,
    unitPrice: formatCents(unitCents),
    amount: formatCents(unitCents * quantity),
    currency: CURRENCY,
    businessUnit: rng.chance(0.6) ? USUAL_BUYER[supplier.category] : rng.pick(BUSINESS_UNITS),
  };
}

/** A day in the window; weekends move back to Friday (the window starts on a Thursday). */
function randomWeekday(rng: Rng): string {
  const day = rng.int(0, WINDOW_DAYS - 1);
  const weekday = new Date(WINDOW_START_MS + day * DAY_MS).getUTCDay();
  const shift = weekday === 6 ? 1 : weekday === 0 ? 2 : 0;
  return new Date(WINDOW_START_MS + Math.max(0, day - shift) * DAY_MS).toISOString().slice(0, 10);
}

export function formatCents(cents: number): string {
  if (!Number.isSafeInteger(cents) || cents < 0) throw new Error(`Invalid cents: ${cents}`);
  return `${Math.floor(cents / 100)}.${String(cents % 100).padStart(2, '0')}`;
}
