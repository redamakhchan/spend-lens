import { useId, type ReactNode } from 'react';
import { Link } from 'react-router';
import { categoryFilter, spendHref, TOP_SUPPLIERS, type Overview } from '@spend-lens/shared';
import { ErrorPanel, Panel } from '../ui';
import { formatCount, formatMoney } from '../spend/format';
import { RankedBars, type RankedRow } from './RankedBars';
import { useOverview, useOverviewUrl } from './useOverview';

function Card({ label, children }: { label: string; children: ReactNode }) {
  return (
    <section aria-label={label} className="rounded-lg border border-slate-200 bg-white p-5 shadow-sm">
      <p className="text-sm text-slate-500">{label}</p>
      <p className="mt-1 text-2xl font-semibold tracking-tight text-slate-900 tabular-nums">{children}</p>
    </section>
  );
}

function Skeleton() {
  return (
    <div className="space-y-6" aria-hidden="true">
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {Array.from({ length: 4 }, (_, i) => (
          <div key={i} className="h-24 animate-pulse rounded-lg bg-slate-200/70" />
        ))}
      </div>
      <div className="space-y-6">
        <div className="h-96 animate-pulse rounded-lg bg-slate-200/70" />
        <div className="h-96 animate-pulse rounded-lg bg-slate-200/70" />
      </div>
    </div>
  );
}

function categoryRows(overview: Overview): RankedRow[] {
  return overview.byCategory.map(({ category, amount, lines }) => {
    const filter = categoryFilter(category);
    return { key: filter, label: category ?? 'Uncategorized', amount, lines, href: spendHref({ category: filter }) };
  });
}

// Exact names, not links: the table's supplier filter is "contains", so it would show more.
const supplierRows = (overview: Overview): RankedRow[] =>
  overview.topSuppliers.map(({ supplier, amount, lines }) => ({ key: supplier, label: supplier, amount, lines }));

export function OverviewPage() {
  const { query, setCurrency } = useOverviewUrl();
  const result = useOverview(query);
  const data = result.data;
  const currencyId = useId();
  const updating = result.isPlaceholderData && result.isFetching;

  let body: ReactNode;
  if (result.isError) {
    body = <ErrorPanel title="Couldn't load the overview" onRetry={() => void result.refetch()} />;
  } else if (!data) {
    body = <Skeleton />;
  } else if (data.currency === null) {
    body = (
      <Panel title="No invoice lines yet">
        <Link to="/" className="font-medium underline">
          Import a CSV
        </Link>{' '}
        to see where the money goes.
      </Panel>
    );
  } else {
    const { currency, totals } = data;
    body = (
      <div className={`space-y-6 transition-opacity ${updating ? 'opacity-50' : ''}`}>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <Card label="Total spend">{formatMoney(totals.amount, currency)}</Card>
          <Card label="Invoice lines">{formatCount(totals.lines)}</Card>
          <Card label="Suppliers">{formatCount(totals.suppliers)}</Card>
          <Card label="Period">
            <span className="text-lg">{totals.from && totals.to ? `${totals.from} to ${totals.to}` : '—'}</span>
          </Card>
        </div>
        {totals.lines === 0 ? (
          <Panel title={`No invoice lines in ${currency}`}>Choose another currency above.</Panel>
        ) : (
          <div className="space-y-6">
            <RankedBars title="Spend by category" rows={categoryRows(data)} currency={currency} />
            <RankedBars title={`Top ${TOP_SUPPLIERS} suppliers`} rows={supplierRows(data)} currency={currency} />
          </div>
        )}
      </div>
    );
  }

  return (
    <main className="mx-auto max-w-7xl space-y-6 px-4 py-8">
      <div className="flex flex-wrap items-baseline justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Overview</h1>
          {data?.currency && (
            <p className="mt-1 text-sm text-slate-500">
              All invoice lines in {data.currency}. Click a category to see its lines.
            </p>
          )}
        </div>
        <div className="flex items-center gap-3 text-sm text-slate-500">
          {result.isPending && <span role="status">Loading overview…</span>}
          {updating && <span role="status">Updating…</span>}
          {data && data.currencies.length > 1 && (
            <label htmlFor={currencyId} className="flex items-center gap-2">
              Currency
              <select
                id={currencyId}
                value={data.currency ?? ''}
                onChange={(e) => setCurrency(e.target.value)}
                className="rounded-md border border-slate-300 bg-white px-2 py-1.5 text-sm text-slate-900 shadow-sm"
              >
                {data.currencies.map((c) => (
                  <option key={c.currency} value={c.currency}>
                    {c.currency}
                  </option>
                ))}
                {/* A currency from the URL with no lines still shows as chosen. */}
                {data.currency && !data.currencies.some((c) => c.currency === data.currency) && (
                  <option value={data.currency}>{data.currency}</option>
                )}
              </select>
            </label>
          )}
        </div>
      </div>
      {body}
    </main>
  );
}
