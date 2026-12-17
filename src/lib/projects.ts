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

/**
 * Deal di divisi lain yang cocok untuk project baru (customer dan nama produk
 * sama). Kosong bila customer atau produk belum dipilih.
 */
export function linkCandidatesQueryOptions(input: {
  tenantId: string | undefined;
  customerId: string;
  productIds: readonly string[];
}) {
  const query: {
    customer_id: string;
    product_ids: string;
    tenant_id?: string;
  } = {
    customer_id: input.customerId,
    product_ids: [...input.productIds].sort().join(","),
  };
  if (input.tenantId) query.tenant_id = input.tenantId;
  return queryOptions({
    queryKey: queryKeys.projects.linkCandidates(query),
    queryFn: () => unwrap(api.api.projects["link-candidates"].$get({ query })),
    enabled: input.customerId !== "" && input.productIds.length > 0,
    staleTime: 30_000,
  });
}
