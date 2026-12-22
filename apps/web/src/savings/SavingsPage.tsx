import { useId } from 'react';
import { Link } from 'react-router';
import { Panel } from '../ui';
import { PriceSection } from './PriceSection';
import { TailSection } from './TailSection';
import { usePriceDifferences, useSavingsUrl, useTailSpend } from './useSavings';

const selectClass = 'rounded-md border border-slate-300 bg-white px-2 py-1.5 text-sm text-slate-900 shadow-sm';

export function SavingsPage() {
  const { search, update } = useSavingsUrl();
  const tail = useTailSpend(search);
  const prices = usePriceDifferences(search);
  const yearId = useId();
  const currencyId = useId();

  // Either answer gives the year, currency and what else there is to offer.
  const scope = tail.data ?? prices.data;
  const nothingImported = scope !== undefined && scope.year === null;

  return (
    <main className="mx-auto max-w-7xl space-y-6 px-4 py-8">
      <div className="flex flex-wrap items-baseline justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Savings</h1>
          {scope?.year != null && scope.currency && (
            <p className="mt-1 text-sm text-slate-500">
              Invoice lines dated {scope.year}, in {scope.currency}.
            </p>
          )}
        </div>
        {scope && (
          <div className="flex items-center gap-3 text-sm text-slate-500">
            {scope.years.length > 1 && scope.year !== null && (
              <div className="flex items-center gap-2">
                {/* Beside the select, not around it, so the label's name is just "Year". */}
                <label htmlFor={yearId}>Year</label>
                <select
                  id={yearId}
                  value={scope.year}
                  onChange={(e) => update({ year: Number(e.target.value), tailPage: 1, pricePage: 1 })}
                  className={selectClass}
                >
                  {scope.years.map((y) => (
                    <option key={y} value={y}>
                      {y}
                    </option>
                  ))}
                  {/* A year from the URL with no lines still shows as chosen. */}
                  {!scope.years.includes(scope.year) && <option value={scope.year}>{scope.year}</option>}
                </select>
              </div>
            )}
            {scope.currencies.length > 1 && scope.currency !== null && (
              <div className="flex items-center gap-2">
                {/* Beside the select, not around it, so the label's name is just "Currency". */}
                <label htmlFor={currencyId}>Currency</label>
                <select
                  id={currencyId}
                  value={scope.currency}
                  onChange={(e) => update({ currency: e.target.value, tailPage: 1, pricePage: 1 })}
                  className={selectClass}
                >
                  {scope.currencies.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                  {!scope.currencies.includes(scope.currency) && <option value={scope.currency}>{scope.currency}</option>}
                </select>
              </div>
            )}
          </div>
        )}
      </div>

      {nothingImported ? (
        <Panel title="No invoice lines yet">
          <Link to="/" className="font-medium underline">
            Import a CSV
          </Link>{' '}
          to look for savings.
        </Panel>
      ) : (
        <>
          <TailSection search={search} update={update} result={tail} />
          <PriceSection update={update} result={prices} />
        </>
      )}
    </main>
  );
}
