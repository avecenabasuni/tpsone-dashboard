import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";

function luminance(hex: string) {
  const [r, g, b] = [0, 2, 4].map((offset) => {
    const c = Number.parseInt(hex.slice(offset, offset + 2), 16) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

for (const selector of [":root", ".dark"]) {
  describe(`Kontras warna ${selector}`, () => {
    const block = env.INDEX_CSS.split(`${selector} {`)[1].split("}")[0];
    const colors = new Map(
      Array.from(
        block.matchAll(/--([\w-]+): #([\da-f]{6});/gi),
        (match) => [match[1], match[2]] as const,
      ),
    );
    function contrast(a: string, b: string) {
      const levels = [a, b].map((name) => {
        const hex = colors.get(name);
        if (!hex) throw new Error(`Warna ${name} tidak ditemukan`);
        return luminance(hex);
      });
      return (Math.max(...levels) + 0.05) / (Math.min(...levels) + 0.05);
    }

    it("teks terbaca pada kanvas dan kartu solid", () => {
      for (const name of [
        "foreground",
        "muted-foreground",
        "steel",
        "activity",
        "intelligence",
        "link",
        "warning",
        "negative",
        "positive",
        "destructive",
      ]) {
        for (const bg of ["background", "card-solid"]) {
          expect(contrast(name, bg), name).toBeGreaterThanOrEqual(4.5);
        }
      }
    });

    it("aksen dan seri umum tetap dalam keluarga biru", () => {
      for (const name of [
        "activity",
        "intelligence",
        "brand",
        "spectrum-1",
        "spectrum-2",
        "spectrum-3",
        "spectrum-4",
        "chart-1",
        "chart-2",
        "chart-3",
        "chart-4",
        "chart-5",
        "viz-above",
        "viz-in",
        "viz-commit",
      ]) {
        const hex = colors.get(name);
        if (!hex) throw new Error(`Warna ${name} tidak ditemukan`);
        const [r, g, b] = [0, 2, 4].map((i) =>
          Number.parseInt(hex.slice(i, i + 2), 16),
        );
        expect(b, name).toBeGreaterThan(g);
        expect(g, name).toBeGreaterThan(r);
      }
    });

    it("angka terbaca sampai ujung skala heatmap", () => {
      expect(contrast("foreground", "heat-peak")).toBeGreaterThanOrEqual(4.5);
    });

    it("seri grafik terlihat pada kartu solid", () => {
      for (const name of [
        "chart-1",
        "chart-2",
        "chart-3",
        "chart-4",
        "chart-5",
        "viz-above",
        "viz-in",
        "viz-commit",
        "viz-dropped",
        "viz-won",
        "viz-lost",
      ]) {
        expect(contrast(name, "card-solid"), name).toBeGreaterThanOrEqual(3);
      }
    });
  });
}
