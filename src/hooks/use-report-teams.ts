import { holdsDeals, type TenantDivision } from "@shared/tenant";
import { useQuery } from "@tanstack/react-query";
import { useSyncExternalStore } from "react";
import { meQueryOptions } from "@/lib/me";
import { getSelected, subscribeSelection } from "@/lib/tenant-selection";

/** Batasi laporan ke divisi aktif tanpa mengubah pemilih tim global. */
export function useReportTeams(division?: TenantDivision | "all") {
  const me = useQuery(meQueryOptions);
  const access = me.data?.tenants.access ?? [];
  const selected = useSyncExternalStore(
    subscribeSelection,
    getSelected,
    getSelected,
  );
  const filtered = division
    ? access
        .filter(
          (team) =>
            selected.includes(team.id) &&
            (division === "all"
              ? holdsDeals(team.division)
              : team.division === division),
        )
        .map((team) => team.id)
    : undefined;
  // Tanpa penyempitan, pertahankan header global dan pemulihan pilihan tim.
  const teamIds =
    filtered?.length && filtered.length === selected.length
      ? undefined
      : filtered;
  return { me, access, selected, teamIds };
}
