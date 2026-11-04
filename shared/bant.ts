// Skor kualifikasi BANT. Setiap komponen bernilai 0 atau 25, total 0 sampai
// 100. Total tidak disimpan di DB; dihitung dari empat komponen.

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
