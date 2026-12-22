import { useCallback, useMemo } from 'react';
import { useSearchParams } from 'react-router';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Overview, parseOverviewSearch, toOverviewSearch, type OverviewQuery } from '@spend-lens/shared';

/** The chosen currency lives in the URL (?currency=EUR); a bad value is ignored. */
export function useOverviewUrl() {
  const [params, setParams] = useSearchParams();
  const query = useMemo(() => parseOverviewSearch(params), [params]);
  const setCurrency = useCallback((currency: string) => setParams(toOverviewSearch({ currency })), [setParams]);
  return { query, setCurrency };
}

export async function fetchOverview(query: OverviewQuery, signal?: AbortSignal): Promise<Overview> {
  const qs = toOverviewSearch(query).toString();
  const res = await fetch(`/api/overview${qs ? `?${qs}` : ''}`, signal ? { signal } : {});
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return Overview.parse(await res.json());
}

export function useOverview(query: OverviewQuery) {
  return useQuery({
    queryKey: ['overview', toOverviewSearch(query).toString()],
    queryFn: ({ signal }) => fetchOverview(query, signal),
    // Switching currency keeps the current numbers on screen until the new ones arrive.
    placeholderData: keepPreviousData,
  });
}
