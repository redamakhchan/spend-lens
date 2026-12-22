import { useId } from 'react';
import { Link, useNavigate } from 'react-router';
import { Bar, BarChart, Rectangle, XAxis, YAxis } from 'recharts';
import type { MoneySum } from '@spend-lens/shared';
import { formatCount, formatMoney } from '../spend/format';

export interface RankedRow {
  /** Stable key; also written to the bar as data-category when the row links somewhere. */
  key: string;
  label: string;
  amount: MoneySum;
  lines: number;
  /** Where clicking the bar or the name goes; none: not clickable. */
  href?: string;
}

const BAR_HEIGHT = 30;

/**
 * A ranked horizontal bar chart with the same data as a list beside it. The list is the
 * accessible version (keyboard, screen readers) and carries the links; the chart is for the eye.
 */
export function RankedBars({ title, rows, currency }: { title: string; rows: RankedRow[]; currency: string }) {
  const headingId = useId();
  const navigate = useNavigate();
  // Bar lengths only: a float is fine for geometry. Every amount shown as text is the exact string.
  const data = rows.map((row) => ({ ...row, value: Number(row.amount) }));
  const clickable = rows.some((row) => row.href);

  return (
    <section aria-labelledby={headingId} className="rounded-lg border border-slate-200 bg-white p-5 shadow-sm">
      <h2 id={headingId} className="text-base font-semibold text-slate-900">
        {title}
      </h2>

      <div className="mt-4 grid gap-6 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)] lg:gap-10">
        <div aria-hidden="true">
          <BarChart
            responsive
            layout="vertical"
            data={data}
            style={{ width: '100%', height: rows.length * BAR_HEIGHT + 16 }}
            margin={{ top: 0, right: 8, bottom: 0, left: 0 }}
          >
            <XAxis type="number" hide />
            <YAxis
              type="category"
              dataKey="label"
              width={180}
              tickLine={false}
              axisLine={false}
              tick={{ fontSize: 12, fill: '#475569' }}
              interval={0}
            />
            <Bar
              dataKey="value"
              fill="#0f766e"
              radius={[0, 3, 3, 0]}
              barSize={18}
              isAnimationActive={false}
              cursor={clickable ? 'pointer' : 'default'}
              onClick={(_, index) => {
                const href = rows[index]?.href;
                if (href) void navigate(href);
              }}
              shape={(props) => {
                const row = rows[props.index];
                return (
                  <g data-category={row?.href ? row.key : undefined}>
                    <Rectangle {...props} />
                  </g>
                );
              }}
            />
          </BarChart>
        </div>

        <ol className="divide-y divide-slate-100 text-sm">
          {rows.map((row) => (
            <li key={row.key} className="flex items-baseline justify-between gap-3 py-1.5">
              <span className="min-w-0 truncate">
                {row.href ? (
                  <Link to={row.href} className="font-medium text-teal-800 underline-offset-2 hover:underline">
                    {row.label}
                  </Link>
                ) : (
                  <span className="font-medium text-slate-800">{row.label}</span>
                )}
                <span className="ml-2 text-xs text-slate-500">
                  {formatCount(row.lines)} {row.lines === 1 ? 'line' : 'lines'}
                </span>
              </span>
              <span className="shrink-0 tabular-nums text-slate-900">{formatMoney(row.amount, currency)}</span>
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
}
