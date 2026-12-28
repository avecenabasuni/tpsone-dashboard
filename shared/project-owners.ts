import type { TenantDivision } from "./tenant";
import type { ProjectView } from "./types";

export const DEAL_ROLES = {
  tps: "TPS · Teknis",
  ps: "PS · Komersial",
} as const;

/** The creator may be on either side of the opportunity. */
export function dealParticipant(
  project: Pick<ProjectView, "divisions">,
  role: TenantDivision,
) {
  return project.divisions.find((d) => d.division === role);
}
