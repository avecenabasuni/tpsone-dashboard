import type { DealType } from "@shared/deal-fields";
import type { FunnelStatus } from "@shared/funnel-status";
import type {
  ProjectFocus,
  ProjectSort,
  ProjectStatus,
  ProjectUpdateInput,
} from "@shared/schemas/project";
import type { StageKey } from "@shared/stages";
import type { TenantDivision } from "@shared/tenant";
import type {
  ProjectListResponse,
  ProjectView,
  RenewalDraft,
} from "@shared/types";
import {
  keepPreviousData,
  type QueryClient,
  queryOptions,
  useQueryClient,
} from "@tanstack/react-query";
import { useCallback } from "react";
import { api } from "./api";
import { ApiError, unwrap } from "./api-error";
import { queryKeys } from "./query-keys";

export const PROJECT_TABS = [
  "detail",
  "updates",
  "history",
  "comments",
  "attachments",
] as const;
export type ProjectTab = (typeof PROJECT_TABS)[number];

/** Filter Funnel yang disimpan di search params URL. */
export type FunnelFilters = {
  /** Older links use tps for an owner in either division. */
  tps?: string;
  tps_owner?: string;
  ps_owner?: string;
  product?: string;
  division?: string;
  status?: ProjectStatus;
  stage?: StageKey;
  funnel_status?: FunnelStatus;
  deal_type?: DealType;
  /** Kuartal target close `YYYY-Qn`. */
  target_quarter?: string;
  /** Kuartal deal selesai `YYYY-Qn`. */
  closed_quarter?: string;
  report_filter?: string;
  poc_quarter?: string;
  team?: TenantDivision;
  focus?: ProjectFocus;
  /** `1` = hanya deal bersama. */
  shared?: "1";
  q?: string;
  sort?: ProjectSort;
  page?: number;
  page_size?: number;
};

function toQuery(filters: FunnelFilters): Record<string, string> {
  return Object.fromEntries(
    Object.entries(filters)
      .filter(([, value]) => value !== undefined && value !== "")
      .map(([key, value]) => [key, String(value)]),
  );
}

/** `GET /api/projects` dengan filter, sort, dan pagination server-side. */
export function projectsQueryOptions(filters: FunnelFilters) {
  const query = toQuery(filters);
  const key = queryKeys.projects.list(query);
  return queryOptions({
    queryKey: key,
    queryFn: () => unwrap(api.api.projects.$get({ query })),
    // Keep the table mounted for pagination only. Never show selectable rows
    // from another team, search, filter or sort under the new controls.
    placeholderData: (data, previous) => {
      if (!previous || previous.queryKey[0] !== key[0]) return undefined;
      const before = previous.queryKey[3];
      const keys = new Set([...Object.keys(before), ...Object.keys(query)]);
      for (const name of keys) {
        if (name !== "page" && before[name] !== query[name]) return undefined;
      }
      return data;
    },
  });
}

/** Angka untuk grafik Funnel. Halaman dan urutan tidak mengubahnya. */
export function projectSummaryQueryOptions({
  sort: _sort,
  page: _page,
  page_size: _size,
  ...filters
}: FunnelFilters) {
  const query = toQuery(filters);
  return queryOptions({
    queryKey: queryKeys.projects.summary(query),
    queryFn: () => unwrap(api.api.projects.summary.$get({ query })),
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

/** Saran renewal dan stage untuk satu deal, dengan tautan ke deal sebelum dan sesudahnya. */
export function projectSuggestionsQueryOptions(id: string) {
  return queryOptions({
    queryKey: queryKeys.projects.suggestions(id),
    queryFn: () =>
      unwrap(api.api.projects[":id"].suggestions.$get({ param: { id } })),
  });
}

/**
 * Body `POST /api/projects` untuk menyetujui renewal apa adanya. `link: "none"`:
 * bila divisi lain punya deal yang sama, server menolak dan pengguna memilih di form.
 */
export function renewalBody(draft: RenewalDraft) {
  return {
    renewal_of: draft.renewal_of,
    tenant_id: draft.tenant.id,
    owner_id: draft.owner.id,
    customer_id: draft.customer.id,
    sales_person_id: draft.sales_person?.id,
    sales_division_id: draft.sales_division?.id ?? null,
    product_ids: draft.products.map((product) => product.id),
    deal_type: draft.deal_type,
    deal_value: draft.deal_value,
    deal_currency: draft.deal_currency,
    distributor: draft.distributor,
    target_close_month: draft.target_close_month,
    link: "none",
  };
}

/**
 * Deal di divisi lain yang cocok untuk project baru (customer dan nama produk
 * sama). Kosong bila customer atau produk belum dipilih.
 */
export function linkCandidatesQueryOptions(input: {
  ownerId: string;
  tenantId: string | undefined;
  customerId: string;
  productIds: readonly string[];
}) {
  const query: {
    owner_id: string;
    customer_id: string;
    product_ids: string;
    tenant_id?: string;
  } = {
    owner_id: input.ownerId,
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

export async function saveProjectChanges(
  queryClient: QueryClient,
  project: ProjectView,
  patch: Partial<ProjectUpdateInput>,
) {
  const body = { ...patch, revision: project.revision };
  try {
    return await unwrap(
      api.api.projects[":id"].$patch({
        param: { id: project.id },
        json: body,
      }),
    );
  } catch (error) {
    if (
      error instanceof ApiError &&
      error.code === "project_revision_conflict"
    ) {
      void queryClient.invalidateQueries({ queryKey: queryKeys.projects.all });
    }
    throw error;
  }
}

/**
 * Simpan satu perubahan dari edit langsung di tabel Funnel: PATCH yang sama
 * dengan form. Baris di semua daftar yang sudah dimuat diganti dengan respons
 * server (nilai turunan ikut benar); detail dan laporan dimuat ulang.
 */
export function useProjectInlineSave() {
  const queryClient = useQueryClient();
  return useCallback(
    async (project: ProjectView, patch: Partial<ProjectUpdateInput>) => {
      const saved = await saveProjectChanges(queryClient, project, patch);
      // Fetch list yang sedang jalan (mis. saat window fokus) bisa membawa
      // data lama dan menimpa baris yang baru disimpan: batalkan dulu.
      const listKey = [...queryKeys.projects.all, "list"];
      await queryClient.cancelQueries({ queryKey: listKey });
      queryClient.setQueriesData<ProjectListResponse>(
        { queryKey: listKey },
        (old) =>
          old && "items" in old
            ? {
                ...old,
                items: old.items.map((item) =>
                  item.id === saved.id ? saved : item,
                ),
              }
            : old,
      );
      void queryClient.invalidateQueries({
        queryKey: queryKeys.projects.detail(project.id),
      });
      // Baris tetap di tempat (ala Notion), tapi list ditandai basi supaya
      // sort/filter dihitung ulang saat list dibuka atau difokuskan lagi.
      void queryClient.invalidateQueries({
        queryKey: listKey,
        refetchType: "none",
      });
      void queryClient.invalidateQueries({ queryKey: queryKeys.reports.all });
      return saved;
    },
    [queryClient],
  );
}
