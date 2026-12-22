import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CategorySuggestions, SuggestionAccepted, SuggestionRejected, SuggestionRun } from '@spend-lens/shared';
import { post, request } from '../api';

export function useSuggestions(page: number) {
  return useQuery({
    queryKey: ['category-suggestions', page],
    queryFn: ({ signal }) =>
      request(`/api/category-suggestions?${new URLSearchParams({ page: String(page) })}`, (b) => CategorySuggestions.parse(b), {
        signal,
      }),
    placeholderData: keepPreviousData,
  });
}

/** Runs the classifier on the descriptions that have no suggestion yet. */
export function useRunClassifier() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () => request('/api/category-suggestions/run', (b) => SuggestionRun.parse(b), post()),
    // A failed run may still have saved earlier batches.
    onSettled: () => queryClient.invalidateQueries({ queryKey: ['category-suggestions'] }),
  });
}

/**
 * Accepting sets categories on lines, so everything that shows categories is refetched:
 * the suggestions, the overview and the spend table. Rejecting changes only the suggestions.
 */
export function useAcceptSuggestion() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: number) => request(`/api/category-suggestions/${id}/accept`, (b) => SuggestionAccepted.parse(b), post()),
    onSettled: () =>
      Promise.all(
        [['category-suggestions'], ['overview'], ['invoice-lines']].map((queryKey) => queryClient.invalidateQueries({ queryKey })),
      ),
  });
}

export function useRejectSuggestion() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: number) => request(`/api/category-suggestions/${id}/reject`, (b) => SuggestionRejected.parse(b), post()),
    onSettled: () => queryClient.invalidateQueries({ queryKey: ['category-suggestions'] }),
  });
}
