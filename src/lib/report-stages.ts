import { FUNNEL_STATUS_LABELS } from "@shared/funnel-status";
import { STAGES, type StageKey } from "@shared/stages";

/** Kelompok stage di laporan (header grup tabel breakdown dan fase di grafik Funnel). */
export const BREAKDOWN_GROUPS = [
  {
    label: FUNNEL_STATUS_LABELS.above_funnel,
    keys: ["presentation", "demo_solution"],
  },
  {
    label: FUNNEL_STATUS_LABELS.in_funnel,
    keys: ["sizing", "assessment", "poc"],
  },
  { label: FUNNEL_STATUS_LABELS.commit, keys: ["tech_proposal"] },
  { label: "Final", keys: ["close_won", "close_lost"] },
] as const satisfies readonly { label: string; keys: readonly StageKey[] }[];

export const STAGE_HEADERS = Object.fromEntries(
  STAGES.map(({ key, label }) => [key, label]),
) as Record<StageKey, string>;

/** Fase (label grup) untuk tiap stage. */
export const STAGE_PHASE = Object.fromEntries(
  BREAKDOWN_GROUPS.flatMap((group) =>
    group.keys.map((key) => [key, group.label]),
  ),
) as Record<StageKey, (typeof BREAKDOWN_GROUPS)[number]["label"]>;

/** Warna batang per stage. `null` = pola bergaris Close Lost. */
export const STAGE_COLOR: Record<StageKey, string | null> = {
  presentation: "var(--viz-above)",
  demo_solution: "var(--viz-above)",
  sizing: "var(--viz-in)",
  assessment: "var(--viz-in)",
  poc: "var(--viz-in)",
  tech_proposal: "var(--viz-commit)",
  close_won: "var(--viz-won)",
  close_lost: null,
};
