import type { ProjectSort, ProjectStatus } from "@shared/schemas/project";
import type { StageKey } from "@shared/stages";
import { keepPreviousData, queryOptions } from "@tanstack/react-query";
import { api } from "./api";
import { ApiError, unwrap } from "./api-error";
import { queryKeys } from "./query-keys";

/** Filter Funnel yang disimpan di search params URL. */
export type FunnelFilters = {
  tps?: string;
  product?: string;
  division?: string;
  status?: ProjectStatus;
  stage?: StageKey;
  q?: string;
  sort?: ProjectSort;
  page?: number;
  page_size?: number;
};

/** `GET /api/projects` dengan filter, sort, dan pagination server-side. */
export function projectsQueryOptions(filters: FunnelFilters) {
  const query: Record<string, string> = {};
  for (const [key, value] of Object.entries(filters)) {
    if (value !== undefined && value !== "") {
      query[key] = String(value);
    }
  }
  return queryOptions({
    queryKey: queryKeys.projects.list(query),
    queryFn: () => unwrap(api.api.projects.$get({ query })),
    placeholderData: keepPreviousData,
  });
}

/** Detail project: ringkasan, produk, dan riwayat stage. */
export function projectDetailQueryOptions(id: string) {
  return queryOptions({
    queryKey: queryKeys.projects.detail(id),
    queryFn: () => unwrap(api.api.projects[":id"].$get({ param: { id } })),
    // 404 tidak akan berubah dengan mengulang; langsung tampilkan.
    retry: (failureCount, error) =>
      !(error instanceof ApiError && error.status === 404) && failureCount < 3,
  });
}
