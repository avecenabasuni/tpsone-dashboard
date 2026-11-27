/** Gaya sel heatmap laporan. */
export type HeatStyle = { background: string; color: string };

/** Persentase warna di atas P ini memakai teks putih. */
const WHITE_TEXT_FROM = 55;

/**
 * Warna sel heatmap: 0 = latar muted; >0 = `--viz-seq` dengan intensitas
 * P = 12 + 78 × (value / max) persen.
 */
export function heatStyle(value: number, max: number): HeatStyle {
  if (value <= 0 || max <= 0) {
    return {
      background: "var(--muted)",
      color: "var(--muted-foreground)",
    };
  }
  const percent = Math.round(12 + 78 * Math.min(1, value / max));
  return {
    background: `color-mix(in oklch, var(--viz-seq) ${percent}%, transparent)`,
    color: percent >= WHITE_TEXT_FROM ? "white" : "var(--foreground)",
  };
}

/** Latar skala heatmap dari 0 sampai max. */
export const HEAT_SCALE_BACKGROUND =
  "linear-gradient(to right, color-mix(in oklch, var(--viz-seq) 12%, transparent), color-mix(in oklch, var(--viz-seq) 90%, transparent))";
