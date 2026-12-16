// Ringkasan Pilihan_Tenant untuk pemilih tim dan judul laporan: semua tim,
// satu divisi penuh (TPS atau PS), satu tim, atau kombinasi bebas.
import {
  TENANT_DIVISION_LABELS,
  TENANT_DIVISIONS,
  type TenantDivision,
} from "../../shared/tenant";

export type TeamRef = { id: string; name: string; division: TenantDivision };

export type TeamScope =
  | { kind: "all" }
  | { kind: "division"; division: TenantDivision }
  | { kind: "single"; team: TeamRef }
  | { kind: "custom"; count: number };

/** Tim di `access` per divisi, urutan divisi tetap (TPS lalu PS). Divisi kosong dibuang. */
export function groupByDivision(
  access: readonly TeamRef[],
): { division: TenantDivision; teams: TeamRef[] }[] {
  return TENANT_DIVISIONS.map((division) => ({
    division,
    teams: access.filter((team) => team.division === division),
  })).filter((group) => group.teams.length > 0);
}

function sameSet(a: readonly string[], b: readonly string[]): boolean {
  if (a.length !== b.length) return false;
  const set = new Set(a);
  return b.every((id) => set.has(id));
}

export function teamScope(
  access: readonly TeamRef[],
  selected: readonly string[],
): TeamScope {
  const ids = selected.filter((id) => access.some((team) => team.id === id));
  if (
    ids.length > 0 &&
    sameSet(
      ids,
      access.map((team) => team.id),
    )
  ) {
    return { kind: "all" };
  }
  if (ids.length === 1) {
    const team = access.find((t) => t.id === ids[0]);
    if (team) return { kind: "single", team };
  }
  for (const { division, teams } of groupByDivision(access)) {
    if (
      sameSet(
        ids,
        teams.map((team) => team.id),
      )
    ) {
      return { kind: "division", division };
    }
  }
  return { kind: "custom", count: ids.length };
}

/** Teks singkat: "Semua tim", "Semua TPS", nama tim, atau "N tim". */
export function teamScopeLabel(scope: TeamScope): string {
  switch (scope.kind) {
    case "all":
      return "Semua tim";
    case "division":
      return `Semua ${TENANT_DIVISION_LABELS[scope.division]}`;
    case "single":
      return scope.team.name;
    case "custom":
      return `${scope.count} tim`;
  }
}
