import {
  groupSuppliers,
  RECENT_MERGES,
  type SupplierGroups,
  type SupplierMerge,
  type SupplierMergeRequest,
} from '@spend-lens/shared';
import { and, asc, desc, eq, gt, inArray, sql } from 'drizzle-orm';
import type { Db } from '../db/client';
import { invoiceLines, supplierMergeLines, supplierMerges } from '../db/schema';

/** A refusal the route turns into an HTTP status with a message. */
export class SupplierError extends Error {
  constructor(
    readonly status: 404 | 409,
    message: string,
  ) {
    super(message);
  }
}

/** Suggested groups. One `group by` in Postgres (a few hundred rows at most); grouping in shared. */
export async function findSupplierGroups(db: Db): Promise<SupplierGroups> {
  const rows = await db
    .select({
      name: invoiceLines.supplierName,
      currency: invoiceLines.currency,
      amount: sql<string>`round(sum(${invoiceLines.amount}), 2)`,
      lines: sql<number>`count(*)`.mapWith(Number),
    })
    .from(invoiceLines)
    .groupBy(invoiceLines.supplierName, invoiceLines.currency);
  return groupSuppliers(rows);
}

/**
 * Rewrites every line of `names` to `into`, in one transaction, and records each line's
 * previous name. Lines already named `into` are recorded too (their previous name is `into`):
 * undo leaves them as they are, and a later merge that builds on this one is seen as such.
 */
export async function mergeSuppliers(db: Db, { names, into }: SupplierMergeRequest): Promise<SupplierMerge> {
  return db.transaction(async (tx) => {
    // Lock the lines, in id order so two merges at once can't deadlock. A merge running at
    // the same time on the same names waits here, then sees the names already gone (404).
    const lines = await tx
      .select({ id: invoiceLines.id, name: invoiceLines.supplierName })
      .from(invoiceLines)
      .where(inArray(invoiceLines.supplierName, names))
      .orderBy(asc(invoiceLines.id))
      .for('update');

    const found = new Set(lines.map((l) => l.name));
    const missing = names.filter((n) => !found.has(n));
    if (missing.length > 0) throw new SupplierError(404, `No invoice lines for: ${missing.join(', ')}`);

    const [merge] = await tx
      .insert(supplierMerges)
      .values({ intoName: into })
      .returning({ id: supplierMerges.id, createdAt: supplierMerges.createdAt });
    await tx
      .insert(supplierMergeLines)
      .values(lines.map((l) => ({ mergeId: merge!.id, lineId: l.id, previousName: l.name })));
    await tx
      .update(invoiceLines)
      .set({ supplierName: into })
      .where(inArray(invoiceLines.supplierName, names.filter((n) => n !== into)));

    return { id: merge!.id, into, names: mergedNames(into, names), lines: lines.length, createdAt: iso(merge!.createdAt) };
  });
}

/** The most recent merges, newest first. */
export async function findSupplierMerges(db: Db): Promise<SupplierMerge[]> {
  const rows = await db
    .select({
      id: supplierMerges.id,
      into: supplierMerges.intoName,
      createdAt: supplierMerges.createdAt,
      names: sql<string[]>`array_agg(distinct ${supplierMergeLines.previousName})`,
      lines: sql<number>`count(*)`.mapWith(Number),
    })
    .from(supplierMerges)
    .innerJoin(supplierMergeLines, eq(supplierMergeLines.mergeId, supplierMerges.id))
    .groupBy(supplierMerges.id)
    .orderBy(desc(supplierMerges.id))
    .limit(RECENT_MERGES);
  return rows.map((r) => ({ ...r, names: mergedNames(r.into, r.names), createdAt: iso(r.createdAt) }));
}

/**
 * Puts every line of a merge back to its previous name and deletes the merge. Refused (409)
 * while a later merge covers any of the same lines: that one has to be undone first, or its
 * own undo would later restore names from the wrong state.
 */
export async function undoSupplierMerge(db: Db, id: number): Promise<SupplierMerge> {
  return db.transaction(async (tx) => {
    const [merge] = await tx.select().from(supplierMerges).where(eq(supplierMerges.id, id)).for('update');
    if (!merge) throw new SupplierError(404, `No merge ${id}`);

    const recorded = await tx
      .select({ lineId: supplierMergeLines.lineId, previousName: supplierMergeLines.previousName })
      .from(supplierMergeLines)
      .where(eq(supplierMergeLines.mergeId, id))
      .orderBy(asc(supplierMergeLines.lineId));
    const lineIds = recorded.map((r) => r.lineId);

    // Same lock order as a merge, so an undo and a merge on the same lines take turns.
    await tx.select({ id: invoiceLines.id }).from(invoiceLines).where(inArray(invoiceLines.id, lineIds)).orderBy(asc(invoiceLines.id)).for('update');

    const [later] = await tx
      .select({ into: supplierMerges.intoName })
      .from(supplierMergeLines)
      .innerJoin(supplierMerges, eq(supplierMerges.id, supplierMergeLines.mergeId))
      .where(and(inArray(supplierMergeLines.lineId, lineIds), gt(supplierMergeLines.mergeId, id)))
      .orderBy(desc(supplierMergeLines.mergeId))
      .limit(1);
    if (later) throw new SupplierError(409, `Undo the later merge first (the merge into ${later.into})`);

    await tx.execute(sql`
      update ${invoiceLines} set supplier_name = ${supplierMergeLines.previousName}
      from ${supplierMergeLines}
      where ${supplierMergeLines.lineId} = ${invoiceLines.id} and ${supplierMergeLines.mergeId} = ${id}`);
    await tx.delete(supplierMerges).where(eq(supplierMerges.id, id)); // its lines go with it (cascade)

    const names = [...new Set(recorded.map((r) => r.previousName))];
    return { id, into: merge.intoName, names: mergedNames(merge.intoName, names), lines: recorded.length, createdAt: iso(merge.createdAt) };
  });
}

/** The kept name first, then the others alphabetically. */
function mergedNames(into: string, names: string[]): string[] {
  return [into, ...names.filter((n) => n !== into).sort()];
}

/** Postgres timestamps ("2026-12-22 10:00:00.123+00") as ISO 8601. */
const iso = (timestamp: string) => new Date(timestamp).toISOString();
