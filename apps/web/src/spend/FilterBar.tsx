import { useEffect, useRef, useState } from 'react';
import {
  CATEGORIES,
  hasFilters,
  SpendQueryFields,
  UNCATEGORIZED,
  type CategoryFilter,
  type SpendQuery,
} from '@spend-lens/shared';

type Update = (
  changes: Partial<SpendQuery> | ((latest: SpendQuery) => Partial<SpendQuery>),
  options?: { replace?: boolean },
) => void;

const DEBOUNCE_MS = 300;

const inputClass =
  'block w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-sm shadow-sm ' +
  'focus:border-slate-500 focus:outline-none focus:ring-2 focus:ring-slate-200 ' +
  'aria-[invalid=true]:border-red-400 aria-[invalid=true]:ring-red-100';
const labelClass = 'flex flex-col gap-1 text-xs font-medium text-slate-600';

/**
 * A text input that writes to the URL after a pause, replacing the history entry, and
 * follows the URL when it changes from elsewhere (Reset filters, back button).
 */
function useDebouncedParam(urlValue: string | undefined, commit: (value: string) => void) {
  const [value, setValue] = useState(urlValue ?? '');
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);

  useEffect(() => setValue(urlValue ?? ''), [urlValue]);
  useEffect(() => () => clearTimeout(timer.current), []);

  const onChange = (next: string) => {
    setValue(next);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => commit(next), DEBOUNCE_MS);
  };
  return [value, onChange] as const;
}

function AmountInput({ label, urlValue, onCommit }: { label: string; urlValue: string | undefined; onCommit: (v?: string) => void }) {
  const [invalid, setInvalid] = useState(false);
  const [value, onChange] = useDebouncedParam(urlValue, (raw) => {
    const parsed = SpendQueryFields.min.safeParse(raw.trim() === '' ? undefined : raw);
    setInvalid(!parsed.success);
    if (parsed.success) onCommit(parsed.data);
  });
  // Show "100.00" from the URL as "100" while the user isn't editing.
  return (
    <label className={labelClass}>
      {label}
      <input
        type="text"
        inputMode="decimal"
        placeholder="0.00"
        value={value === urlValue && urlValue?.endsWith('.00') ? urlValue.slice(0, -3) : value}
        aria-invalid={invalid}
        onChange={(e) => onChange(e.target.value)}
        className={`${inputClass} w-28 tabular-nums`}
      />
    </label>
  );
}

export function FilterBar({ query, update }: { query: SpendQuery; update: Update }) {
  const [supplier, onSupplier] = useDebouncedParam(query.supplier, (v) => update({ supplier: v.trim() || undefined }, { replace: true }));

  return (
    <form
      role="search"
      aria-label="Filter invoice lines"
      onSubmit={(e) => e.preventDefault()}
      className="flex flex-wrap items-end gap-3 rounded-lg border border-slate-200 bg-white p-3"
    >
      <label className={`${labelClass} min-w-48 flex-1`}>
        Supplier
        <input
          type="search"
          placeholder="Any supplier"
          value={supplier}
          onChange={(e) => onSupplier(e.target.value)}
          className={inputClass}
        />
      </label>

      <label className={labelClass}>
        Category
        <select
          value={query.category ?? ''}
          onChange={(e) => update({ category: (e.target.value || undefined) as CategoryFilter | undefined })}
          className={inputClass}
        >
          <option value="">All categories</option>
          {CATEGORIES.map((c) => (
            <option key={c} value={c}>
              {c}
            </option>
          ))}
          <option value={UNCATEGORIZED}>Uncategorized</option>
        </select>
      </label>

      <label className={labelClass}>
        From
        <input
          type="date"
          value={query.from ?? ''}
          max={query.to}
          onChange={(e) => update({ from: e.target.value || undefined })}
          className={inputClass}
        />
      </label>
      <label className={labelClass}>
        To
        <input
          type="date"
          value={query.to ?? ''}
          min={query.from}
          onChange={(e) => update({ to: e.target.value || undefined })}
          className={inputClass}
        />
      </label>

      <AmountInput label="Min amount" urlValue={query.min} onCommit={(min) => update({ min }, { replace: true })} />
      <AmountInput label="Max amount" urlValue={query.max} onCommit={(max) => update({ max }, { replace: true })} />

      {hasFilters(query) && (
        <button
          type="button"
          onClick={() => update({ supplier: undefined, category: undefined, from: undefined, to: undefined, min: undefined, max: undefined })}
          className="rounded-md px-3 py-1.5 text-sm font-medium text-slate-600 hover:bg-slate-100 hover:text-slate-900"
        >
          Reset filters
        </button>
      )}
    </form>
  );
}
