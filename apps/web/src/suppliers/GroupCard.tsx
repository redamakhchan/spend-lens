import { useState } from 'react';
import type { SupplierGroup, SupplierNameTotal } from '@spend-lens/shared';
import { primaryButtonClass } from '../ui';
import { formatCount, formatMoney } from '../spend/format';

const amounts = (n: SupplierNameTotal) => n.amounts.map((a) => formatMoney(a.amount, a.currency)).join(' · ');

/**
 * One suggested group: tick the names to merge (all by default) and choose the one to keep
 * (the suggested spelling by default). The kept name is always among the ticked ones.
 */
export function GroupCard({
  group,
  busy,
  onMerge,
}: {
  group: SupplierGroup;
  busy: boolean;
  onMerge: (names: string[], into: string) => void;
}) {
  const [included, setIncluded] = useState<ReadonlySet<string>>(() => new Set(group.names.map((n) => n.name)));
  const [kept, setKept] = useState(group.suggested);

  const chosen = group.names.map((n) => n.name).filter((name) => included.has(name));

  // The kept name is always a ticked one: the chosen radio while it's ticked, otherwise the first
  // ticked name (none when nothing is ticked). Derived, so no sequence of clicks can leave it unticked.
  const into = included.has(kept) ? kept : chosen[0];

  const toggle = (name: string, on: boolean) => {
    const next = new Set(included);
    if (on) next.add(name);
    else next.delete(name);
    setIncluded(next);
    if (!on && name === kept) {
      // Leaving out the kept name hands "keep" to the first name still ticked.
      const first = group.names.find((n) => next.has(n.name));
      if (first) setKept(first.name);
    } else if (on && !included.has(kept)) {
      // Nothing ticked was kept (every name had been left out): keep the first one ticked again.
      setKept(name);
    }
  };

  const keep = (name: string) => {
    setKept(name);
    if (!included.has(name)) setIncluded(new Set([...included, name]));
  };

  return (
    <section
      aria-label={`Suggested group: ${group.suggested}`}
      className="rounded-lg border border-slate-200 bg-white p-5 shadow-sm"
    >
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-base font-semibold text-slate-900">{group.suggested}</h2>
        <p className="text-sm text-slate-500">
          {group.names.length} spellings · {formatCount(group.lines)} lines
        </p>
      </div>

      <table className="mt-3 w-full table-fixed text-sm">
        <thead>
          <tr className="text-left text-xs uppercase tracking-wide text-slate-500">
            <th className="w-16 py-1 font-medium">Merge</th>
            <th className="w-16 py-1 font-medium">Keep</th>
            <th className="py-1 font-medium">Name as written</th>
            <th className="w-20 py-1 text-right font-medium">Lines</th>
            <th className="w-36 py-1 text-right font-medium">Spend</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100">
          {group.names.map((n) => (
            <tr key={n.name} className={included.has(n.name) ? '' : 'text-slate-400'}>
              <td className="py-1.5">
                <input
                  type="checkbox"
                  aria-label={`Include ${n.name}`}
                  checked={included.has(n.name)}
                  onChange={(e) => toggle(n.name, e.target.checked)}
                  className="size-4 accent-teal-700"
                />
              </td>
              <td className="py-1.5">
                <input
                  type="radio"
                  name={`keep-${group.key}`}
                  aria-label={`Keep ${n.name}`}
                  checked={into === n.name}
                  onChange={() => keep(n.name)}
                  className="size-4 accent-teal-700"
                />
              </td>
              <td className="truncate py-1.5 font-medium">{n.name}</td>
              <td className="py-1.5 text-right tabular-nums">{formatCount(n.lines)}</td>
              <td className="py-1.5 text-right tabular-nums">{amounts(n)}</td>
            </tr>
          ))}
        </tbody>
      </table>

      <div className="mt-4 flex justify-end">
        <button
          type="button"
          disabled={busy || chosen.length < 2 || !into}
          onClick={() => into && onMerge(chosen, into)}
          className={primaryButtonClass}
        >
          Merge {chosen.length} names{into ? ` into ${into}` : ''}
        </button>
      </div>
    </section>
  );
}
