import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ApiError,
  SupplierGroups,
  SupplierMerge,
  SupplierMerges,
  type SupplierMergeRequest,
} from '@spend-lens/shared';

async function request<T>(url: string, parse: (body: unknown) => T, init?: RequestInit): Promise<T> {
  const res = await fetch(url, init);
  const body: unknown = await res.json().catch(() => null);
  if (!res.ok) {
    // The API explains refusals (404, 409, 400); show its message when there is one.
    const error = ApiError.safeParse(body);
    throw new Error(error.success ? error.data.message : `HTTP ${res.status}`);
  }
  return parse(body);
}

const post = (body?: object): RequestInit =>
  body === undefined
    ? { method: 'POST' }
    : { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) };

export function useSupplierGroups() {
  return useQuery({
    queryKey: ['supplier-groups'],
    queryFn: ({ signal }) => request('/api/supplier-groups', (b) => SupplierGroups.parse(b), { signal }),
  });
}

export function useSupplierMerges() {
  return useQuery({
    queryKey: ['supplier-merges'],
    queryFn: ({ signal }) => request('/api/supplier-merges', (b) => SupplierMerges.parse(b).merges, { signal }),
  });
}

/**
 * A merge or undo rewrites supplier names, so everything that shows them is refetched:
 * the groups, the merge history, the overview's top 10, the spend table and the savings view.
 */
function useRefreshAfterChange() {
  const queryClient = useQueryClient();
  return () =>
    Promise.all(
      [['supplier-groups'], ['supplier-merges'], ['overview'], ['invoice-lines'], ['savings']].map((queryKey) =>
        queryClient.invalidateQueries({ queryKey }),
      ),
    );
}

export function useMergeSuppliers() {
  const refresh = useRefreshAfterChange();
  return useMutation({
    mutationFn: (req: SupplierMergeRequest) => request('/api/supplier-merges', (b) => SupplierMerge.parse(b), post(req)),
    onSettled: refresh,
  });
}

export function useUndoMerge() {
  const refresh = useRefreshAfterChange();
  return useMutation({
    mutationFn: (id: number) => request(`/api/supplier-merges/${id}/undo`, (b) => SupplierMerge.parse(b), post()),
    onSettled: refresh,
  });
}
