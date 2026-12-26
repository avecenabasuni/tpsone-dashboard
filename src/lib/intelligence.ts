import { JAKARTA_TIME_ZONE, todayJakarta, toJakartaDate } from "@shared/dates";
import { updateSources } from "@shared/schemas/intelligence";
import { type QueryClient, queryOptions } from "@tanstack/react-query";
import { api } from "./api";
import { unwrap } from "./api-error";
import { queryKeys } from "./query-keys";

export function intelligenceOptions(
  projectId?: string,
  filters?: {
    status?: string;
    source?: string;
    kind?: string;
    offset?: string;
    record_offset?: string;
  },
) {
  return queryOptions({
    queryKey: [...queryKeys.intelligence.list(projectId), filters],
    // Jangan tampilkan cuplikan bukti lama ketika pengguna kembali setelah penghapusan.
    gcTime: 0,
    queryFn: () =>
      unwrap(
        api.api.intelligence.$get({
          query: { project_id: projectId, ...filters },
        }),
      ),
  });
}

export function refreshProjectData(client: QueryClient) {
  return Promise.all(
    [
      queryKeys.projects.all,
      queryKeys.activities.all,
      queryKeys.intelligence.all,
      queryKeys.reports.all,
    ].map((queryKey) => client.invalidateQueries({ queryKey })),
  );
}

const time = new Intl.DateTimeFormat("id-ID", {
  dateStyle: "medium",
  timeStyle: "short",
  timeZone: JAKARTA_TIME_ZONE,
});
export function updateTime(ms: number | null) {
  return ms ? `${time.format(ms)} WIB` : "Belum ada";
}
export const sourceNames = { ...updateSources, ai: "AI" };

const clock = new Intl.DateTimeFormat("id-ID", {
  timeZone: JAKARTA_TIME_ZONE,
  hour: "2-digit",
  minute: "2-digit",
});
const date = new Intl.DateTimeFormat("id-ID", {
  timeZone: JAKARTA_TIME_ZONE,
  day: "numeric",
  month: "short",
  year: "numeric",
});

export function compactTime(ms: number) {
  return toJakartaDate(ms) === todayJakarta()
    ? clock.format(ms) + " WIB"
    : date.format(ms);
}
