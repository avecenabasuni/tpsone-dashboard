// Skor kualifikasi BANT. Setiap komponen bernilai 0 atau 25, total 0 sampai
// 100. Total tidak disimpan di DB; dihitung dari empat komponen. Priority dan
// POC Decision juga dihitung dari total ini.
import type { PocDecision, Priority } from "./schemas/project";

export const BANT_VALUES = [0, 25] as const;
export type BantValue = (typeof BANT_VALUES)[number];

export const BANT_KEYS = [
  "bant_budget",
  "bant_authority",
  "bant_need",
  "bant_timeline",
] as const;
export type BantKey = (typeof BANT_KEYS)[number];

export type BantScores = Record<BantKey, number>;

/** Label dan penjelasan Legend (sheet) untuk setiap komponen. */
export const BANT_LEGEND: Record<
  BantKey,
  { label: string; zero: string; full: string }
> = {
  bant_budget: {
    label: "Budget",
    zero: "Belum ada budget",
    full: "Ada budget",
  },
  bant_authority: {
    label: "Authority",
    zero: "Belum jelas / hanya user",
    full: "Langsung ke decision maker",
  },
  bant_need: {
    label: "Need",
    zero: "Belum jelas",
    full: "Critical / urgent",
  },
  bant_timeline: {
    label: "Timeline",
    zero: "Belum jelas",
    full: "Sudah ada target waktu",
  },
};

/** Total Score BANT (0 sampai 100). */
export function bantTotal(scores: BantScores): number {
  return BANT_KEYS.reduce((sum, key) => sum + scores[key], 0);
}

/** Teks tooltip satu komponen, contoh "Budget: 0 = Belum ada budget, 25 = Ada budget". */
export function bantTooltip(key: BantKey): string {
  const legend = BANT_LEGEND[key];
  return `${legend.label}: 0 = ${legend.zero}, 25 = ${legend.full}`;
}

/** Ambang Total Score BANT untuk Priority dan POC Decision (formula sheet). */
export const BANT_HIGH_MIN = 75;
export const BANT_MEDIUM_MIN = 50;

/** Priority dari Total Score: ≥ 75 `high`, ≥ 50 `medium`, selain itu `low`. */
export function bantPriority(total: number): Priority {
  if (total >= BANT_HIGH_MIN) {
    return "high";
  }
  if (total >= BANT_MEDIUM_MIN) {
    return "medium";
  }
  return "low";
}

/** POC Decision dari Total Score: ≥ 75 `approve`, ≥ 50 `review`, selain itu `reject`. */
export function bantPocDecision(total: number): PocDecision {
  if (total >= BANT_HIGH_MIN) {
    return "approve";
  }
  if (total >= BANT_MEDIUM_MIN) {
    return "review";
  }
  return "reject";
}
