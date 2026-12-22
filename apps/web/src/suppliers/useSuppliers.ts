import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  SupplierGroups,
  SupplierMerge,
  SupplierMerges,
  type SupplierMergeRequest,
} from '@spend-lens/shared';
import { post, request } from '../api';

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
