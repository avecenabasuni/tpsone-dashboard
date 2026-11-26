import type { SuggestionStatus } from "@shared/schemas/suggestion";
import { queryOptions } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { unwrap } from "@/lib/api-error";
import { queryKeys } from "@/lib/query-keys";

/** Daftar saran untuk halaman admin. Tanpa status berarti semua. */
export function suggestionsQueryOptions(status: SuggestionStatus | undefined) {
  return queryOptions({
    queryKey: queryKeys.suggestions.list(status),
    queryFn: () =>
      unwrap(api.api.suggestions.$get({ query: status ? { status } : {} })),
  });
}

/** Saran yang sudah diterapkan, untuk halaman Changelog (semua login). */
export const implementedSuggestionsQueryOptions = queryOptions({
  queryKey: queryKeys.suggestions.implemented,
  queryFn: () => unwrap(api.api.suggestions.implemented.$get()),
});
