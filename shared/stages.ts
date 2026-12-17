// Stage funnel dan derivasinya (design.md, "Stage").
//
// Aturan:
// - `current_stage` = event dengan tanggal terbaru. Jika tanggalnya sama,
//   ambil `order` tertinggi.
// - `is_closed` = ada event `close_won` atau `close_lost`, atau status funnel
//   Dropped (shared/funnel-status.ts; deal ditutup tanpa stage penutup).
// Fungsi di file ini murni dan agnostik runtime. Dipakai server (cache di
// `projects`) dan UI (chip dan timeline).

export const STAGES = [
  {
    key: "presentation",
    label: "Presentation",
    group: "above_funnel",
    order: 1,
    color: "blue",
  },
  {
    key: "demo_solution",
    label: "Demo Solution",
    group: "above_funnel",
    order: 2,
    color: "blue",
  },
  {
    key: "sizing",
    label: "Sizing",
    group: "in_funnel",
    order: 3,
    color: "amber",
  },
  {
    key: "assessment",
    label: "Assessment",
    group: "in_funnel",
    order: 4,
    color: "amber",
  },
  { key: "poc", label: "POC", group: "in_funnel", order: 5, color: "orange" },
  {
    key: "tech_proposal",
    label: "Tech Proposal",
    group: "commit",
    order: 6,
    color: "purple",
  },
  {
    key: "close_won",
    label: "Close Won",
    group: "final",
    order: 7,
    color: "green",
  },
  {
    key: "close_lost",
    label: "Close Lost",
    group: "final",
    order: 8,
    color: "red",
  },
] as const;

export type StageDefinition = (typeof STAGES)[number];
export type StageKey = StageDefinition["key"];
export type StageGroup = StageDefinition["group"];
export type StageColor = StageDefinition["color"];

/** Kunci stage dalam urutan `order`. Dipakai sebagai enum zod dan kolom DB. */
export const STAGE_KEYS = STAGES.map((stage) => stage.key) as [
  StageKey,
  ...StageKey[],
];

const STAGE_BY_KEY: Record<StageKey, StageDefinition> = Object.fromEntries(
  STAGES.map((stage) => [stage.key, stage]),
) as Record<StageKey, StageDefinition>;

/** Definisi stage (label, warna, urutan) dari kuncinya. */
export function stageOf(key: StageKey): StageDefinition {
  return STAGE_BY_KEY[key];
}

/** Stage penutup. Saling eksklusif dan membuat project `is_closed`. */
export function isCloseStage(key: StageKey): boolean {
  return key === "close_won" || key === "close_lost";
}

/** Satu event stage: kunci stage dan tanggal bisnis `YYYY-MM-DD`. */
export type StageEvent = { stage: StageKey; date: string };

/** Cache stage pada project. */
export type StageState = {
  current_stage: StageKey | null;
  is_closed: boolean;
};

/**
 * Menurunkan `current_stage` dan `is_closed` dari seluruh event stage sebuah
 * project. Urutan input tidak berpengaruh.
 */
export function deriveStageState(events: StageEvent[]): StageState {
  let latest: StageEvent | null = null;
  for (const event of events) {
    if (
      latest === null ||
      event.date > latest.date ||
      (event.date === latest.date &&
        stageOf(event.stage).order > stageOf(latest.stage).order)
    ) {
      latest = event;
    }
  }
  return {
    current_stage: latest?.stage ?? null,
    is_closed: events.some((event) => isCloseStage(event.stage)),
  };
}
