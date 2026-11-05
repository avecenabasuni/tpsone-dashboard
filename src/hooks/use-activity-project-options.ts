import { useQuery } from "@tanstack/react-query";

import { meQueryOptions } from "@/lib/me";
import { projectsQueryOptions } from "@/lib/projects";

/** Project open yang boleh dipilih untuk aktivitas. Staff hanya melihat project miliknya (Req 7.2). */
export function useActivityProjectOptions(enabled: boolean) {
  const me = useQuery(meQueryOptions);
  const manageAll = me.data?.permissions.manageAllRecords ?? false;

  return useQuery({
    ...projectsQueryOptions({
      status: "open",
      sort: "customer_asc",
      page_size: 100,
      tps: manageAll ? undefined : me.data?.actor.personnelId,
    }),
    enabled: enabled && me.data !== undefined,
  });
}
