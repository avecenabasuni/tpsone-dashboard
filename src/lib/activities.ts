import type { ActivityUpdateInput } from "@shared/schemas/activity";
import type { ActivityView } from "@shared/types";
import { queryOptions, useQueryClient } from "@tanstack/react-query";
import { useCallback } from "react";
import { api } from "./api";
import { unwrap } from "./api-error";
import { queryKeys } from "./query-keys";

/** Filter halaman Aktivitas, disimpan di search params URL. `type` = id tipe. */
export type ActivityFilters = {
  q?: string;
  limit?: string;
  offset?: string;
  project_id?: string;
  tps?: string;
  type?: string;
  from?: string;
  to?: string;
};

/** `GET /api/activities` dengan filter. Filter kosong berarti semua data. */
export function activitiesQueryOptions(filters: ActivityFilters) {
  const query: Record<string, string> = {};
  for (const [key, value] of Object.entries(filters)) {
    if (value) {
      query[key] = value;
    }
  }
  return queryOptions({
    queryKey: queryKeys.activities.list(query),
    queryFn: () => unwrap(api.api.activities.$get({ query })),
  });
}

/** Semua tipe aktivitas (`GET /api/activity-types` tanpa kata kunci), untuk filter. */
export const activityTypesQueryOptions = queryOptions({
  queryKey: queryKeys.activityTypes.list,
  queryFn: () => unwrap(api.api["activity-types"].$get({ query: { q: "" } })),
  staleTime: 60_000,
});

/**
 * Simpan satu perubahan dari edit langsung di tabel Aktivitas (PATCH yang
 * sama dengan dialog). Baris di daftar yang sudah dimuat diganti dengan
 * respons server; laporan dimuat ulang.
 */
export function useActivityInlineSave() {
  const queryClient = useQueryClient();
  return useCallback(
    async (activity: ActivityView, patch: Partial<ActivityUpdateInput>) => {
      const saved = await unwrap(
        api.api.activities[":id"].$patch({
          param: { id: activity.id },
          json: patch,
        }),
      );
      // Fetch list yang sedang jalan (mis. saat window fokus) bisa membawa
      // data lama dan menimpa baris yang baru disimpan: batalkan dulu.
      const listKey = [...queryKeys.activities.all, "list"];
      await queryClient.cancelQueries({ queryKey: listKey });
      queryClient.setQueriesData<{ items: ActivityView[] }>(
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
