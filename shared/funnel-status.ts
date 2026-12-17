// Status funnel bersama untuk deal TPS ↔ PS (satu record dipakai berdua).
//
// Aturan (plan shared deals, PR B):
// - Status disimpan di `projects.funnel_status` dan dilihat/diubah kedua divisi.
// - Stage teknis TPS yang pindah ke grup lain menggeser status ke grup itu.
// - Stage penutup menentukan Won/Lost. Status Won/Lost dari form menambah
//   stage penutup; status terbuka menghapus stage penutup (deal dibuka lagi).
// - Dropped = deal tidak dilanjutkan: tertutup tanpa stage penutup, tidak
//   berubah oleh stage non-final.
// Fungsi di file ini murni dan agnostik runtime. SQL yang setara ada di
// `worker/services/stage-rules.ts` (`funnelStatusSql`).
import {
  isCloseStage,
  STAGES,
  type StageGroup,
  type StageKey,
  stageOf,
} from "./stages";

export const FUNNEL_STATUSES = [
  "above_funnel",
  "in_funnel",
  "commit",
  "won",
  "lost",
  "dropped",
] as const;
export type FunnelStatus = (typeof FUNNEL_STATUSES)[number];

export const FUNNEL_STATUS_LABELS: Record<FunnelStatus, string> = {
  above_funnel: "Above funnel",
  in_funnel: "In funnel",
  commit: "Commit",
  won: "Won",
  lost: "Lost",
  dropped: "Dropped",
};

/** Status yang menutup deal. */
export const CLOSED_FUNNEL_STATUSES = ["won", "lost", "dropped"] as const;

export function isClosedFunnelStatus(status: FunnelStatus): boolean {
  return (CLOSED_FUNNEL_STATUSES as readonly string[]).includes(status);
}

/** Status yang setara dengan satu stage (grup stage, atau Won/Lost untuk penutup). */
export function statusOfStage(stage: StageKey): FunnelStatus {
  if (stage === "close_won") return "won";
  if (stage === "close_lost") return "lost";
  return stageOf(stage).group as Exclude<StageGroup, "final">;
}

/** Urutan status terbuka, untuk stage pertama (lihat `statusAfterStageChange`). */
export const OPEN_STATUS_RANK: Record<FunnelStatus, number> = {
  above_funnel: 1,
  in_funnel: 2,
  commit: 3,
  won: 0,
  lost: 0,
  dropped: 0,
};

/** Stage penutup untuk status Won/Lost, `null` untuk status lain. */
export function closeStageOf(status: FunnelStatus): StageKey | null {
  if (status === "won") return "close_won";
  if (status === "lost") return "close_lost";
  return null;
}

/**
 * Status baru setelah stage berubah. `previousStage` dan `nextStage` adalah
 * `current_stage` sebelum dan sesudah; `nextClose` stage penutup yang ada
 * sesudah perubahan (null jika tidak ada).
 */
export function statusAfterStageChange(input: {
  status: FunnelStatus;
  previousStage: StageKey | null;
  nextStage: StageKey | null;
  nextClose: StageKey | null;
}): FunnelStatus {
  const { status, previousStage, nextStage, nextClose } = input;
  if (nextClose !== null) return statusOfStage(nextClose);
  // Stage penutup dihapus: deal dibuka lagi di grup stage terakhirnya.
  if (status === "won" || status === "lost") {
    return nextStage === null ? "above_funnel" : statusOfStage(nextStage);
  }
  if (status === "dropped") return "dropped";
  if (nextStage === null) return status;
  // Stage pertama: status manual (mis. salinan deal berstatus Commit) tidak
  // diturunkan; hanya naik bila grup stage-nya lebih maju.
  if (previousStage === null) {
    const next = statusOfStage(nextStage);
    return OPEN_STATUS_RANK[next] > OPEN_STATUS_RANK[status] ? next : status;
  }
  const previousGroup =
    previousStage === null ? null : statusOfStage(previousStage);
  const nextGroup = statusOfStage(nextStage);
  return previousGroup === nextGroup ? status : nextGroup;
}

/**
 * Daftar stage setelah status diubah manual: Won/Lost memastikan stage
 * penutupnya ada (penutup lain dibuang); status lain membuang stage penutup.
 */
export function stageKeysForStatus(
  stageKeys: readonly StageKey[],
  status: FunnelStatus,
): StageKey[] {
  const open = stageKeys.filter((key) => !isCloseStage(key));
  const close = closeStageOf(status);
  return close === null ? open : [...open, close];
}

/** Status awal project baru dari stage yang dicentang. */
export function initialStatus(stageKeys: readonly StageKey[]): FunnelStatus {
  const close = stageKeys.find(isCloseStage);
  if (close) return statusOfStage(close);
  let best: StageKey | null = null;
  for (const key of stageKeys) {
    if (best === null || stageOf(key).order > stageOf(best).order) best = key;
  }
  return best === null ? "above_funnel" : statusOfStage(best);
}

/** Grup stage per status, untuk SQL dan dokumentasi. */
export const STAGE_STATUS: { stage: StageKey; status: FunnelStatus }[] =
  STAGES.map((stage) => ({
    stage: stage.key,
    status: statusOfStage(stage.key),
  }));
