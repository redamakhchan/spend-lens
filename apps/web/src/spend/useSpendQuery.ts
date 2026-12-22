import { useCallback, useMemo, useRef } from 'react';
import { useSearchParams } from 'react-router';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { parseSpendSearch, SpendPage, toSpendSearch, type SpendQuery } from '@spend-lens/shared';

/**
 * The URL is the only state for the spend table. Reads it with the shared, forgiving parser;
 * writes it back short (defaults left out).
 */
export function useSpendUrl() {
  const [params, setParams] = useSearchParams();
  const query = useMemo(() => parseSpendSearch(params), [params]);

  // The latest parameters we wrote, so quick successive changes build on each other.
  // React Router's setSearchParams(fn) passes the params of the last render, so two changes
  // before a re-render (From then To, Min then Max) would otherwise overwrite one another.
  // When the router delivers new params (Reset, back button, a link), they win.
  const latest = useRef(params);
  const seen = useRef(params);
  if (seen.current !== params) {
    seen.current = params;
    latest.current = params;
  }

  /**
   * Filter and sort changes go back to page 1; `replace` keeps typing out of the history.
   * Pass a function to change relative to the latest query (Next/Previous), so a quick
   * double click moves two pages, not one.
   */
  const update = useCallback(
    (
      changes: Partial<SpendQuery> | ((latestQuery: SpendQuery) => Partial<SpendQuery>),
      { replace = false }: { replace?: boolean } = {},
    ) => {
      const current = parseSpendSearch(latest.current);
      const delta = typeof changes === 'function' ? changes(current) : changes;
      const next = toSpendSearch({ ...current, page: 1, ...delta });
      latest.current = next;
      setParams(next, { replace });
    },
    [setParams],
  );

  return { query, update };
}

export async function fetchSpendPage(query: SpendQuery, signal?: AbortSignal): Promise<SpendPage> {
  const qs = toSpendSearch(query).toString();
  const res = await fetch(`/api/invoice-lines${qs ? `?${qs}` : ''}`, signal ? { signal } : {});
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return SpendPage.parse(await res.json());
}

export function useSpendPage(query: SpendQuery) {
  const key = toSpendSearch(query).toString();
  return useQuery({
    // Every server-side setting is in the key, so each view has its own cache entry.
    queryKey: ['invoice-lines', key],
    queryFn: ({ signal }) => fetchSpendPage(query, signal),
    // Keep the previous page on screen (dimmed) while the next one loads.
    placeholderData: keepPreviousData,
  });
}
