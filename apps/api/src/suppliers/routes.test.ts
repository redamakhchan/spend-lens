import {
  ApiError,
  centsToMoney,
  moneyToCents,
  supplierKey,
  SupplierGroups,
  SupplierMerge,
  SupplierMerges,
  type InvoiceLine,
} from '@spend-lens/shared';
import { generateInvoiceLines } from '@spend-lens/seed';
import { asc, eq, sql } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { buildApp } from '../app';
import { invoiceLines } from '../db/schema';
import { replaceImport } from '../imports/store';
import { useTestDb } from '../test/db';

const db = useTestDb();
const app = buildApp({ db });
beforeAll(() => app.ready());
afterAll(() => app.close());

const load = (lines: InvoiceLine[]) => replaceImport(db, { filename: 'test.csv', lines, rejected: 0 });

const line = (supplierName: string, amount = '10.00', over: Partial<InvoiceLine> = {}): InvoiceLine => ({
  date: '2026-01-01',
  supplierName,
  description: 'Item',
  category: null,
  quantity: 1,
  unitPrice: amount,
  amount,
  currency: 'USD',
  businessUnit: 'IT',
  ...over,
});

/** The e2e fixture's shape: ACME in three spellings, a Vertex pair, a typo pair, singles. */
const LINES: InvoiceLine[] = [
  ...Array.from({ length: 3 }, () => line('ACME Corp', '1000.00')),
  ...Array.from({ length: 2 }, () => line('Acme Corporation', '1200.00')),
  line('ACME corp.', '150.00'),
  line('Vertex Computing Inc.', '2000.00'),
  line('VERTEX COMPUTING INC', '1800.00'),
  line('Meridian Consulting Group', '1750.00'),
  line('Meridian Consluting Group', '1500.00'),
  line('Northwind Traders', '4000.00'),
];

const inject = (method: 'GET' | 'POST', url: string, payload?: object) =>
  app.inject(payload === undefined ? { method, url } : { method, url, payload });

async function groups() {
  const res = await inject('GET', '/supplier-groups');
  expect(res.statusCode, res.body).toBe(200);
  return SupplierGroups.parse(res.json());
}

async function merge(names: string[], into: string) {
  const res = await inject('POST', '/supplier-merges', { names, into });
  expect(res.statusCode, res.body).toBe(201);
  return SupplierMerge.parse(res.json());
}

async function undo(id: number) {
  return inject('POST', `/supplier-merges/${id}/undo`);
}

async function history() {
  const res = await inject('GET', '/supplier-merges');
  expect(res.statusCode, res.body).toBe(200);
  return SupplierMerges.parse(res.json()).merges;
}

/** Every line's id and supplier name, in id order: the whole state merges touch. */
const names = () => db.select({ id: invoiceLines.id, name: invoiceLines.supplierName }).from(invoiceLines).orderBy(asc(invoiceLines.id));

describe('GET /supplier-groups', () => {
  it('suggests the duplicate groups, most lines first, with the most-used spelling to keep', async () => {
    await load(LINES);
    const result = await groups();
    expect(result.suppliers).toBe(8);
    expect(result.groups.map((g) => [g.suggested, g.names.map((n) => n.name)])).toEqual([
      ['ACME Corp', ['ACME Corp', 'Acme Corporation', 'ACME corp.']],
      ['Vertex Computing Inc.', ['Vertex Computing Inc.', 'VERTEX COMPUTING INC']],
    ]);
    expect(result.groups[0]!.names[1]).toEqual({
      name: 'Acme Corporation',
      lines: 2,
      amounts: [{ currency: 'USD', amount: '2400.00', lines: 2 }],
    });
  });

  it('matches an independent SQL count on the 200 seed lines', async () => {
    const seed = generateInvoiceLines({ seed: 42, count: 200 });
    await load(seed);
    const result = await groups();

    const perName = (await db.execute(sql`
      select supplier_name as name, count(*)::int as lines, sum(amount)::text as amount
      from invoice_lines group by supplier_name`)) as unknown as { name: string; lines: number; amount: string }[];
    expect(result.suppliers).toBe(perName.length);

    // Every name in a group has exactly its SQL count and sum; groups are exactly the keys
    // shared by two or more names.
    const sqlByName = new Map(perName.map((r) => [r.name, r]));
    for (const group of result.groups) {
      for (const n of group.names) {
        expect(supplierKey(n.name)).toBe(group.key);
        expect({ lines: n.lines, amount: n.amounts[0]!.amount }).toEqual({ lines: sqlByName.get(n.name)!.lines, amount: sqlByName.get(n.name)!.amount });
      }
      expect(group.lines).toBe(group.names.reduce((s, n) => s + n.lines, 0));
    }
    const keys = new Map<string, number>();
    for (const r of perName) keys.set(supplierKey(r.name), (keys.get(supplierKey(r.name)) ?? 0) + 1);
    expect(result.groups.map((g) => g.key).sort()).toEqual([...keys].filter(([, n]) => n > 1).map(([k]) => k).sort());
    // JS check of one sum, in exact cents.
    const acme = seed.filter((l) => l.supplierName === 'ACME Corp');
    const acmeName = result.groups.flatMap((g) => g.names).find((n) => n.name === 'ACME Corp');
    if (acmeName) expect(acmeName.amounts[0]!.amount).toBe(centsToMoney(acme.reduce((s, l) => s + moneyToCents(l.amount), 0n)));
  });

  it('returns nothing to suggest when nothing is imported', async () => {
    expect(await groups()).toEqual({ groups: [], suppliers: 0 });
  });

  it('answers on 20,000 lines in under 300 ms', async () => {
    await load(generateInvoiceLines({ seed: 42, count: 20_000 }));
    await groups(); // warm-up
    const times: number[] = [];
    for (let i = 0; i < 5; i++) {
      const started = performance.now();
      const result = await groups();
      times.push(performance.now() - started);
      expect(result.groups.length).toBeGreaterThan(20);
    }
    const worst = Math.max(...times);
    console.info(`supplier groups on 20,000 lines: worst of 5 = ${worst.toFixed(1)} ms`);
    expect(worst).toBeLessThan(300);
  }, 30_000);
});

describe('POST /supplier-merges', () => {
  beforeEach(() => load(LINES));

  it('rewrites exactly the lines of the merged names, and no others', async () => {
    const before = await names();
    const result = await merge(['ACME Corp', 'Acme Corporation'], 'ACME Corp');
    expect(result).toMatchObject({ into: 'ACME Corp', names: ['ACME Corp', 'Acme Corporation'], lines: 5 });

    const after = await names();
    expect(after.map((l) => l.id)).toEqual(before.map((l) => l.id));
    for (const [i, b] of before.entries()) {
      const expected = b.name === 'Acme Corporation' ? 'ACME Corp' : b.name;
      expect(after[i]!.name).toBe(expected);
    }
    expect(after.filter((l) => l.name === 'ACME corp.')).toHaveLength(1); // left out of the merge
  });

  it('updates what the overview and groups report', async () => {
    await merge(['ACME Corp', 'Acme Corporation'], 'ACME Corp');
    const acme = (await groups()).groups.find((g) => g.key === 'acme')!;
    expect(acme.names.map((n) => [n.name, n.lines, n.amounts[0]!.amount])).toEqual([
      ['ACME Corp', 5, '5400.00'],
      ['ACME corp.', 1, '150.00'],
    ]);
  });

  it('can keep any of the names, and a merge of a whole group removes the group', async () => {
    await merge(['ACME Corp', 'Acme Corporation', 'ACME corp.'], 'Acme Corporation');
    expect((await names()).filter((l) => /acme/i.test(l.name)).map((l) => l.name)).toEqual(Array(6).fill('Acme Corporation'));
    expect((await groups()).groups.map((g) => g.key)).toEqual(['vertexcomputing']);
  });

  it('can merge names the rule did not group (the typo pair)', async () => {
    const result = await merge(['Meridian Consulting Group', 'Meridian Consluting Group'], 'Meridian Consulting Group');
    expect(result.lines).toBe(2);
  });

  it('lists merges newest first', async () => {
    const first = await merge(['ACME Corp', 'Acme Corporation'], 'ACME Corp');
    const second = await merge(['Vertex Computing Inc.', 'VERTEX COMPUTING INC'], 'Vertex Computing Inc.');
    expect(await history()).toEqual([second, first]);
  });

  it.each([
    [{ names: ['ACME Corp'], into: 'ACME Corp' }, /^names: Choose at least 2 names$/],
    [{ names: ['ACME Corp', 'Acme Corporation'], into: 'Other' }, /^into: Must be one of the names$/],
    [{ names: 'ACME Corp', into: 'ACME Corp' }, /^names: /],
    [{}, /names: .*; into: /],
  ])('refuses %j with a 400', async (payload, message) => {
    const res = await inject('POST', '/supplier-merges', payload);
    expect(res.statusCode).toBe(400);
    expect(ApiError.parse(res.json()).message).toMatch(message);
    expect(await history()).toEqual([]);
  });

  it('refuses a name with no lines (404) and changes nothing', async () => {
    const before = await names();
    const res = await inject('POST', '/supplier-merges', { names: ['ACME Corp', 'Nobody Ltd'], into: 'ACME Corp' });
    expect(res.statusCode).toBe(404);
    expect(ApiError.parse(res.json()).message).toBe('No invoice lines for: Nobody Ltd');
    expect(await names()).toEqual(before);
    expect(await history()).toEqual([]);
  });

  it('waits for lines another transaction holds, then works from their new names', async () => {
    // Another transaction (say, a merge running at the same time) holds the Acme Corporation
    // lines and renames them. The request must wait for it, then see the new names: it finds
    // "Acme Corporation" gone (404) instead of recording a merge from stale names.
    let pending!: ReturnType<typeof inject>;
    await db.transaction(async (tx) => {
      await tx.select({ id: invoiceLines.id }).from(invoiceLines).where(eq(invoiceLines.supplierName, 'Acme Corporation')).for('update');
      pending = inject('POST', '/supplier-merges', { names: ['ACME Corp', 'Acme Corporation'], into: 'ACME Corp' });
      await new Promise((resolve) => setTimeout(resolve, 300)); // let the request reach the lock
      await tx.update(invoiceLines).set({ supplierName: 'ACME Corp' }).where(eq(invoiceLines.supplierName, 'Acme Corporation'));
    });
    const res = await pending;
    expect(res.statusCode, res.body).toBe(404);
    expect(ApiError.parse(res.json()).message).toBe('No invoice lines for: Acme Corporation');
    expect(await history()).toEqual([]);
  });
});

describe('POST /supplier-merges/:id/undo', () => {
  beforeEach(() => load(LINES));

  it('puts every line back to its exact previous name and removes the merge', async () => {
    const before = await names();
    const { id } = await merge(['ACME Corp', 'Acme Corporation', 'ACME corp.'], 'Acme Corporation');

    const res = await undo(id);
    expect(res.statusCode, res.body).toBe(200);
    expect(SupplierMerge.parse(res.json())).toMatchObject({ id, into: 'Acme Corporation', lines: 6 });
    expect(await names()).toEqual(before);
    expect(await history()).toEqual([]);
  });

  it('refuses while a later merge covers the same lines, then works in reverse order', async () => {
    const before = await names();
    const first = await merge(['ACME Corp', 'Acme Corporation'], 'ACME Corp');
    const second = await merge(['ACME Corp', 'ACME corp.'], 'ACME corp.');

    const refused = await undo(first.id);
    expect(refused.statusCode).toBe(409);
    expect(ApiError.parse(refused.json()).message).toBe('Undo the later merge first (the merge into ACME corp.)');

    expect((await undo(second.id)).statusCode).toBe(200);
    expect((await undo(first.id)).statusCode).toBe(200);
    expect(await names()).toEqual(before);
  });

  it('undoes merges of other lines in any order', async () => {
    const before = await names();
    const acme = await merge(['ACME Corp', 'Acme Corporation'], 'ACME Corp');
    const vertex = await merge(['Vertex Computing Inc.', 'VERTEX COMPUTING INC'], 'Vertex Computing Inc.');
    expect((await undo(acme.id)).statusCode).toBe(200);
    expect((await undo(vertex.id)).statusCode).toBe(200);
    expect(await names()).toEqual(before);
  });

  it('404 for an unknown or already undone merge, 400 for a bad id', async () => {
    const { id } = await merge(['ACME Corp', 'Acme Corporation'], 'ACME Corp');
    expect((await undo(id)).statusCode).toBe(200);
    const again = await undo(id);
    expect(again.statusCode).toBe(404);
    expect(ApiError.parse(again.json()).message).toBe(`No merge ${id}`);
    expect((await undo(999)).statusCode).toBe(404);
    expect((await inject('POST', '/supplier-merges/abc/undo')).statusCode).toBe(400);
    expect((await inject('POST', '/supplier-merges/0/undo')).statusCode).toBe(400);
  });

  it('a new import clears the history, so an old merge can no longer be undone', async () => {
    const { id } = await merge(['ACME Corp', 'Acme Corporation'], 'ACME Corp');
    await load(LINES);
    expect(await history()).toEqual([]);
    expect((await undo(id)).statusCode).toBe(404);
  });
});
