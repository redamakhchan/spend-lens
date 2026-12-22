import type { ReactNode } from 'react';
import { Link } from 'react-router';
import { hasFilters, PAGE_SIZE, toSpendSearch } from '@spend-lens/shared';
import { FilterBar } from './FilterBar';
import { SpendTable } from './SpendTable';
import { formatCount } from './format';
import { useSpendPage, useSpendUrl } from './useSpendQuery';

const buttonClass =
  'rounded-md border border-slate-300 bg-white px-3 py-1.5 text-sm font-medium shadow-sm hover:bg-slate-50 ' +
  'disabled:cursor-not-allowed disabled:opacity-40';

function Panel({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="rounded-lg border border-dashed border-slate-300 bg-white px-6 py-10 text-center">
      <p className="font-medium text-slate-900">{title}</p>
      <div className="mt-3 text-sm text-slate-600">{children}</div>
    </div>
  );
}

export function SpendPage() {
  const { query, update } = useSpendUrl();
  const result = useSpendPage(query);
  const data = result.data;
  const resetFilters = () =>
    update({ supplier: undefined, category: undefined, from: undefined, to: undefined, min: undefined, max: undefined });

  const loading = result.isPending;
  const updating = result.isPlaceholderData && result.isFetching;
  const total = data?.total ?? 0;
  const lastPage = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const first = (query.page - 1) * PAGE_SIZE + 1;
  const last = first + (data?.rows.length ?? 0) - 1;

  let empty: ReactNode = null;
  if (data && data.rows.length === 0 && !updating) {
    if (total > 0) {
      empty = (
        <Panel title="This page is past the end">
          <Link to={{ search: toSpendSearch({ ...query, page: 1 }).toString() }} className="font-medium underline">
            Go to page 1
          </Link>
        </Panel>
      );
    } else if (hasFilters(query)) {
      empty = (
        <Panel title="No lines match these filters">
          <button type="button" onClick={resetFilters} className={buttonClass}>
            Reset filters
          </button>
        </Panel>
      );
    } else {
      empty = (
        <Panel title="No invoice lines yet">
          <Link to="/" className="font-medium underline">
            Import a CSV
          </Link>{' '}
          to see where the money goes.
        </Panel>
      );
    }
  }

  return (
    <main className="mx-auto max-w-7xl space-y-4 px-4 py-8">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h1 className="text-2xl font-semibold tracking-tight">Spend</h1>
        <p className="flex items-center gap-3 text-sm text-slate-500">
          {updating && (
            <span role="status" className="text-slate-500">
              Updating…
            </span>
          )}
          {loading && <span role="status">Loading invoice lines…</span>}
          {data && data.rows.length > 0 && (
            <span>
              Showing {formatCount(first)}–{formatCount(last)} of {formatCount(total)}
            </span>
          )}
        </p>
      </div>

      <FilterBar query={query} update={update} />

      {result.isError ? (
        <div role="alert" className="rounded-lg border border-red-200 bg-red-50 px-6 py-8 text-center">
          <p className="font-medium text-red-800">Couldn't load invoice lines</p>
          <p className="mt-1 text-sm text-red-700">Check that the API is running, then try again.</p>
          <button type="button" onClick={() => void result.refetch()} className={`${buttonClass} mt-4`}>
            Try again
          </button>
        </div>
      ) : (
        <>
          <SpendTable
            rows={data?.rows}
            query={query}
            loading={loading}
            updating={updating}
            onSort={(sort, dir) => update({ sort, dir })}
          />
          {empty}
          {data && total > 0 && data.rows.length > 0 && (
            <nav aria-label="Pages" className="flex items-center justify-between text-sm text-slate-600">
              <span>
                Page {formatCount(query.page)} of {formatCount(lastPage)}
              </span>
              <div className="flex gap-2">
                <button
                  type="button"
                  disabled={query.page <= 1}
                  onClick={() => update((q) => ({ page: Math.max(1, q.page - 1) }))}
                  className={buttonClass}
                >
                  Previous
                </button>
                <button
                  type="button"
                  disabled={query.page >= lastPage}
                  onClick={() => update((q) => ({ page: Math.min(lastPage, q.page + 1) }))}
                  className={buttonClass}
                >
                  Next
                </button>
              </div>
            </nav>
          )}
        </>
      )}
    </main>
  );
}
