import { useCallback, useMemo } from 'react';
import { useSearchParams } from 'react-router';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import {
  parseSavingsSearch,
  PriceDifferences,
  priceQueryOf,
  TailSpend,
  tailQueryOf,
  toSavingsSearch,
  type SavingsSearch,
} from '@spend-lens/shared';

/** Year, currency, tail amount and both page numbers live in the URL; bad values are ignored. */
export function useSavingsUrl() {
  const [params, setParams] = useSearchParams();
  const search = useMemo(() => parseSavingsSearch(params), [params]);
  const update = useCallback(
    (patch: Partial<SavingsSearch>) => setParams((current) => toSavingsSearch({ ...parseSavingsSearch(current), ...patch })),
    [setParams],
  );
  return { search, update };
}

async function getJson<T>(path: string, query: Record<string, string>, schema: { parse: (data: unknown) => T }, signal: AbortSignal) {
  const res = await fetch(`${path}?${new URLSearchParams(query)}`, { signal });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return schema.parse(await res.json());
}

export function useTailSpend(search: SavingsSearch) {
  const query = tailQueryOf(search);
  return useQuery({
    queryKey: ['savings', 'tail', query],
    queryFn: ({ signal }) => getJson('/api/savings/tail', query, TailSpend, signal),
    // Paging or a new amount keeps the current numbers on screen until the new ones arrive.
    placeholderData: keepPreviousData,
  });
}

export function usePriceDifferences(search: SavingsSearch) {
  const query = priceQueryOf(search);
  return useQuery({
    queryKey: ['savings', 'prices', query],
    queryFn: ({ signal }) => getJson('/api/savings/prices', query, PriceDifferences, signal),
    placeholderData: keepPreviousData,
  });
}
