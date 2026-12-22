import { Fragment, useId, useState } from 'react';
import type { UseQueryResult } from '@tanstack/react-query';
import { shareOf, type PriceDifferences, type PriceRow, type SavingsSearch } from '@spend-lens/shared';
import { buttonClass, Card, ErrorPanel, Panel } from '../ui';
import { formatCount, formatMoney, formatShare } from '../spend/format';
import { Pager } from './Pager';

const COLUMNS = 6;

/** Each supplier's price for one description, cheapest first. */
function SupplierPrices({ row, currency, id }: { row: PriceRow; currency: string; id: string }) {
  const price = (min: string, max: string) =>
    min === max ? formatMoney(min, currency) : `${formatMoney(min, currency)}–${formatMoney(max, currency)}`;
  return (
    <table id={id} aria-label={`Prices for ${row.description}`} className="w-full table-fixed text-sm">
      <thead>
        <tr className="text-left text-xs uppercase tracking-wide text-slate-500">
          <th className="py-1 font-medium">Supplier</th>
          <th className="w-40 py-1 text-right font-medium">Unit price</th>
          <th className="w-20 py-1 text-right font-medium">Lines</th>
          <th className="w-24 py-1 text-right font-medium">Quantity</th>
          <th className="w-32 py-1 text-right font-medium">Spend</th>
          <th className="w-36 py-1 text-right font-medium">Saving at lowest</th>
        </tr>
      </thead>
      <tbody className="divide-y divide-slate-200/70">
        {row.bySupplier.map((s) => (
          <tr key={s.supplier}>
            <td className="truncate py-1">{s.supplier}</td>
            <td className="py-1 text-right tabular-nums">{price(s.minPrice, s.maxPrice)}</td>
            <td className="py-1 text-right tabular-nums">{formatCount(s.lines)}</td>
            <td className="py-1 text-right tabular-nums">{formatCount(s.quantity)}</td>
            <td className="py-1 text-right tabular-nums">{formatMoney(s.amount, currency)}</td>
            <td className="py-1 text-right tabular-nums">{formatMoney(s.saving, currency)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function PriceTable({ data, currency }: { data: PriceDifferences; currency: string }) {
  const [open, setOpen] = useState<ReadonlySet<string>>(new Set());
  const baseId = useId();
  const toggle = (description: string) =>
    setOpen((current) => {
      const next = new Set(current);
      if (!next.delete(description)) next.add(description);
      return next;
    });

  return (
    <table aria-label="Descriptions bought at different prices" className="w-full table-fixed text-sm">
      <thead>
        <tr className="border-b border-slate-200 text-left text-xs uppercase tracking-wide text-slate-500">
          <th className="py-2 font-medium">Description</th>
          <th className="w-24 py-2 text-right font-medium">Suppliers</th>
          <th className="w-64 py-2 pl-4 text-right font-medium">Lowest price</th>
          <th className="w-28 py-2 text-right font-medium">Highest</th>
          <th className="w-32 py-2 text-right font-medium">Spend</th>
          <th className="w-36 py-2 text-right font-medium">Possible saving</th>
        </tr>
      </thead>
      <tbody className="divide-y divide-slate-100">
        {data.rows.map((row, i) => {
          const expanded = open.has(row.description);
          const detailId = `${baseId}-${i}`;
          return (
            <Fragment key={row.description}>
              <tr>
                <td className="py-1.5">
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      aria-label={`Suppliers for ${row.description}`}
                      aria-expanded={expanded}
                      aria-controls={expanded ? detailId : undefined}
                      onClick={() => toggle(row.description)}
                      className={`${buttonClass} px-1.5 py-0.5 text-xs`}
                    >
                      <span aria-hidden="true" className={`inline-block transition-transform ${expanded ? 'rotate-90' : ''}`}>
                        ▸
                      </span>
                    </button>
                    <span className="truncate">{row.description}</span>
                  </div>
                </td>
                <td className="py-1.5 pl-4 text-right tabular-nums">{formatCount(row.suppliers)}</td>
                <td className="py-1.5 pl-4 text-right tabular-nums">
                  {formatMoney(row.lowest.price, currency)}
                  {/* Its own line, so a long name never runs into the next column. */}
                  <span className="block truncate text-xs text-slate-500" title={row.lowest.supplier}>
                    at {row.lowest.supplier}
                  </span>
                </td>
                <td className="py-1.5 text-right tabular-nums">{formatMoney(row.highest, currency)}</td>
                <td className="py-1.5 text-right tabular-nums">{formatMoney(row.amount, currency)}</td>
                <td className="py-1.5 text-right font-medium tabular-nums">{formatMoney(row.saving, currency)}</td>
              </tr>
              {expanded && (
                <tr className="bg-slate-50">
                  <td colSpan={COLUMNS} className="px-8 py-2">
                    <SupplierPrices row={row} currency={currency} id={detailId} />
                  </td>
                </tr>
              )}
            </Fragment>
          );
        })}
      </tbody>
    </table>
  );
}

export function PriceSection({
  update,
  result,
}: {
  update: (patch: Partial<SavingsSearch>) => void;
  result: UseQueryResult<PriceDifferences>;
}) {
  const headingId = useId();
  const data = result.data;
  const updating = result.isPlaceholderData && result.isFetching;

  let body;
  if (result.isError) {
    body = <ErrorPanel title="Couldn't load price differences" onRetry={() => void result.refetch()} />;
  } else if (!data || data.currency === null) {
    body = result.isPending ? <p className="text-sm text-slate-500">Loading price differences…</p> : null;
  } else {
    const { currency } = data;
    body = (
      <div className={`space-y-4 transition-opacity ${updating ? 'opacity-50' : ''}`}>
        <div className="grid gap-4 sm:grid-cols-2">
          <Card label="Descriptions with different prices">{formatCount(data.descriptions)}</Card>
          <Card label="Possible saving">
            {formatMoney(data.saving, currency)}{' '}
            <span className="text-base font-normal text-slate-500">{formatShare(shareOf(data.saving, data.spend))} of spend</span>
          </Card>
        </div>
        {data.descriptions === 0 ? (
          <Panel title={`No description was bought from several suppliers at different prices in ${data.year}`}>
            Nothing to compare yet.
          </Panel>
        ) : (
          <div>
            {/* Paging and the expanded rows reset together: the table remounts per page. */}
            <PriceTable key={data.page} data={data} currency={currency} />
            <Pager label="Price differences pages" page={data.page} total={data.descriptions} onPage={(pricePage) => update({ pricePage })} />
          </div>
        )}
      </div>
    );
  }

  return (
    <section aria-labelledby={headingId} className="space-y-4 rounded-lg border border-slate-200 bg-white p-5 shadow-sm">
      <div>
        <h2 id={headingId} className="text-lg font-semibold text-slate-900">
          Price differences
        </h2>
        <p className="mt-1 text-sm text-slate-500">
          The same description bought from several suppliers at different unit prices. The possible saving prices every
          line at the lowest unit price seen for its description that year: an upper bound, since volume, quality and
          contract terms aren't taken into account.
        </p>
      </div>
      {body}
    </section>
  );
}
