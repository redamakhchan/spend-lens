import { useState, type ReactNode } from 'react';
import { Link } from 'react-router';
import type { SupplierMerge } from '@spend-lens/shared';
import { buttonClass, ErrorPanel, Panel } from '../ui';
import { formatCount } from '../spend/format';
import { GroupCard } from './GroupCard';
import { useMergeSuppliers, useSupplierGroups, useSupplierMerges, useUndoMerge } from './useSuppliers';

/** What the last action did, shown until the next one. */
type Outcome = { kind: 'merged'; merge: SupplierMerge } | { kind: 'undone'; merge: SupplierMerge } | { kind: 'failed'; message: string };

const others = (m: SupplierMerge) => m.names.filter((n) => n !== m.into);

function Skeleton() {
  return (
    <div className="space-y-4" aria-hidden="true">
      {Array.from({ length: 3 }, (_, i) => (
        <div key={i} className="h-48 animate-pulse rounded-lg bg-slate-200/70" />
      ))}
    </div>
  );
}

export function SuppliersPage() {
  const groups = useSupplierGroups();
  const merges = useSupplierMerges();
  const merge = useMergeSuppliers();
  const undo = useUndoMerge();
  const [outcome, setOutcome] = useState<Outcome | null>(null);
  const busy = merge.isPending || undo.isPending;

  const failed = (err: Error) => setOutcome({ kind: 'failed', message: err.message });
  const doMerge = (names: string[], into: string) =>
    merge.mutate({ names, into }, { onSuccess: (m) => setOutcome({ kind: 'merged', merge: m }), onError: failed });
  const doUndo = (id: number) =>
    undo.mutate(id, { onSuccess: (m) => setOutcome({ kind: 'undone', merge: m }), onError: failed });

  let body: ReactNode;
  if (groups.isError) {
    body = <ErrorPanel title="Couldn't load suppliers" onRetry={() => void groups.refetch()} />;
  } else if (!groups.data) {
    body = <Skeleton />;
  } else if (groups.data.suppliers === 0) {
    body = (
      <Panel title="No invoice lines yet">
        <Link to="/" className="font-medium underline">
          Import a CSV
        </Link>{' '}
        to look for duplicate supplier names.
      </Panel>
    );
  } else if (groups.data.groups.length === 0) {
    body = (
      <Panel title="No duplicate names found">{formatCount(groups.data.suppliers)} supplier names checked.</Panel>
    );
  } else {
    body = (
      <div className="space-y-4">
        {groups.data.groups.map((group) => (
          // Keyed by its names, so a group that changed after a merge starts fresh.
          <GroupCard key={`${group.key}:${group.names.map((n) => n.name).join('|')}`} group={group} busy={busy} onMerge={doMerge} />
        ))}
      </div>
    );
  }

  return (
    <main className="mx-auto max-w-5xl space-y-6 px-4 py-8">
      <div className="flex flex-wrap items-baseline justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Suppliers</h1>
          <p className="mt-1 max-w-2xl text-sm text-slate-500">
            Names that differ only in case, punctuation or legal suffix (Inc, Ltd, LLC, SARL…) are suggested as one
            supplier. A merge renames every line; Undo puts the old names back.
          </p>
        </div>
        {groups.isPending && (
          <span role="status" className="text-sm text-slate-500">
            Loading suppliers…
          </span>
        )}
      </div>

      {outcome?.kind === 'failed' ? (
        <div role="alert" className="rounded-md border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
          {outcome.message}
        </div>
      ) : outcome ? (
        <div role="status" className="flex items-center justify-between gap-3 rounded-md border border-teal-200 bg-teal-50 px-4 py-3 text-sm text-teal-900">
          {outcome.kind === 'merged' ? (
            <>
              <span>
                Merged {outcome.merge.names.length} names into {outcome.merge.into} ({formatCount(outcome.merge.lines)}{' '}
                {outcome.merge.lines === 1 ? 'line' : 'lines'})
              </span>
              <button type="button" disabled={busy} onClick={() => doUndo(outcome.merge.id)} className={buttonClass}>
                Undo
              </button>
            </>
          ) : (
            <span>Undid the merge into {outcome.merge.into}</span>
          )}
        </div>
      ) : null}

      {body}

      <section aria-labelledby="recent-merges" className="rounded-lg border border-slate-200 bg-white p-5 shadow-sm">
        <h2 id="recent-merges" className="text-base font-semibold text-slate-900">
          Recent merges
        </h2>
        {merges.data && merges.data.length === 0 && <p className="mt-2 text-sm text-slate-500">No merges yet.</p>}
        {merges.isError && <p className="mt-2 text-sm text-red-700">Couldn't load recent merges.</p>}
        <ul className="mt-2 divide-y divide-slate-100 text-sm">
          {merges.data?.map((m) => (
            <li key={m.id} className="flex items-center justify-between gap-3 py-2">
              <span>
                <span className="font-medium">{others(m).join(', ')}</span> → <span className="font-medium">{m.into}</span>
                <span className="ml-2 text-xs text-slate-500">
                  {formatCount(m.lines)} {m.lines === 1 ? 'line' : 'lines'} ·{' '}
                  {new Date(m.createdAt).toLocaleString('en-US', { dateStyle: 'medium', timeStyle: 'short' })}
                </span>
              </span>
              <button type="button" disabled={busy} onClick={() => doUndo(m.id)} className={buttonClass}>
                Undo
              </button>
            </li>
          ))}
        </ul>
      </section>
    </main>
  );
}
