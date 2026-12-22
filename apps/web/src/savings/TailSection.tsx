import { useId, useState, type FormEvent } from 'react';
import type { UseQueryResult } from '@tanstack/react-query';
import { shareOf, TailUnder, type Money, type SavingsSearch, type TailSpend } from '@spend-lens/shared';
import { Card, ErrorPanel, Panel, primaryButtonClass } from '../ui';
import { formatCount, formatMoney, formatShare } from '../spend/format';
import { Pager } from './Pager';

/** "10000.00" → "10000", "2500.50" stays: what a person would type. */
const asTyped = (money: Money) => money.replace(/\.00$/, '');

/** The amount input. Remounted (by key) when the URL's amount changes, so it shows that amount. */
function UnderForm({ under, onApply }: { under: Money; onApply: (under: Money) => void }) {
  const [value, setValue] = useState(asTyped(under));
  const [error, setError] = useState<string | null>(null);
  const inputId = useId();
  const errorId = useId();

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const parsed = TailUnder.safeParse(value);
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? 'Expected an amount more than 0');
      return;
    }
    setError(null);
    onApply(parsed.data);
  };

  return (
    <form onSubmit={submit} noValidate className="flex flex-wrap items-end gap-2">
      <label htmlFor={inputId} className="text-sm text-slate-600">
        <span className="block">Yearly spend under</span>
        <input
          id={inputId}
          inputMode="decimal"
          value={value}
          onChange={(e) => setValue(e.target.value)}
          aria-invalid={error !== null}
          aria-describedby={error ? errorId : undefined}
          className="mt-1 w-36 rounded-md border border-slate-300 bg-white px-2 py-1.5 text-sm text-slate-900 shadow-sm tabular-nums"
        />
      </label>
      <button type="submit" className={primaryButtonClass}>
        Apply
      </button>
      {error && (
        <p id={errorId} role="alert" className="w-full text-sm text-red-700">
          {error}
        </p>
      )}
    </form>
  );
}

export function TailSection({
  search,
  update,
  result,
}: {
  search: SavingsSearch;
  update: (patch: Partial<SavingsSearch>) => void;
  result: UseQueryResult<TailSpend>;
}) {
  const headingId = useId();
  const data = result.data;
  const updating = result.isPlaceholderData && result.isFetching;

  let body;
  if (result.isError) {
    body = <ErrorPanel title="Couldn't load tail spend" onRetry={() => void result.refetch()} />;
  } else if (!data || data.currency === null) {
    body = result.isPending ? <p className="text-sm text-slate-500">Loading tail spend…</p> : null;
  } else {
    const { currency } = data;
    body = (
      <div className={`space-y-4 transition-opacity ${updating ? 'opacity-50' : ''}`}>
        <div className="grid gap-4 sm:grid-cols-3">
          <Card label="Tail suppliers">
            {formatCount(data.suppliers)}{' '}
            <span className="text-base font-normal text-slate-500">of {formatCount(data.allSuppliers)}</span>
          </Card>
          <Card label="Tail spend total">{formatMoney(data.amount, currency)}</Card>
          <Card label="Share of spend">{formatShare(shareOf(data.amount, data.spend))}</Card>
        </div>
        {data.suppliers === 0 ? (
          <Panel title={`No supplier spent under ${formatMoney(data.under, currency)} in ${data.year}`}>
            Try a higher amount.
          </Panel>
        ) : (
          <div>
            <table aria-label="Tail suppliers" className="w-full table-fixed text-sm">
              <thead>
                <tr className="border-b border-slate-200 text-left text-xs uppercase tracking-wide text-slate-500">
                  <th className="py-2 font-medium">Supplier</th>
                  <th className="w-24 py-2 text-right font-medium">Lines</th>
                  <th className="w-40 py-2 text-right font-medium">Spend</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {data.rows.map((r) => (
                  <tr key={r.supplier}>
                    <td className="truncate py-1.5">{r.supplier}</td>
                    <td className="py-1.5 text-right tabular-nums">{formatCount(r.lines)}</td>
                    <td className="py-1.5 text-right tabular-nums">{formatMoney(r.amount, currency)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <Pager label="Tail suppliers pages" page={data.page} total={data.suppliers} onPage={(tailPage) => update({ tailPage })} />
          </div>
        )}
      </div>
    );
  }

  return (
    <section aria-labelledby={headingId} className="space-y-4 rounded-lg border border-slate-200 bg-white p-5 shadow-sm">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h2 id={headingId} className="text-lg font-semibold text-slate-900">
            Tail spend
          </h2>
          <p className="mt-1 text-sm text-slate-500">Suppliers whose total for the year is under the amount.</p>
        </div>
        <UnderForm key={search.under} under={search.under} onApply={(under) => update({ under, tailPage: 1 })} />
      </div>
      {body}
    </section>
  );
}
