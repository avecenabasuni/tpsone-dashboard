/** Gaya sel heatmap laporan. */
export type HeatStyle = { background: string; color: string };

// Kedua tema memakai skala safir opak agar latar kaca tidak mengubah
// kontras angka. Warna puncak disesuaikan dengan teks masing-masing tema.
function heatColor(percent: number) {
  return `color-mix(in srgb, var(--heat-peak) ${percent}%, var(--card-solid))`;
}

export function heatStyle(value: number, max: number): HeatStyle {
  if (value <= 0 || max <= 0) {
    return {
      background: "var(--muted)",
      color: "var(--muted-foreground)",
    };
  }
  const percent = Math.round(12 + 78 * Math.min(1, value / max));
  return {
    background: heatColor(percent),
    color: "var(--foreground)",
  };
}

export const HEAT_SCALE_BACKGROUND = `linear-gradient(to right, ${heatColor(12)}, ${heatColor(90)})`;
