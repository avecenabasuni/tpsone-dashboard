import { describe, expect, it } from "vitest";
import { heatStyle } from "../../src/lib/heat";

describe("heatStyle", () => {
  it("nilai 0 memakai gaya kosong (muted)", () => {
    expect(heatStyle(0, 10)).toEqual({
      background: "var(--muted)",
      color: "var(--muted-foreground)",
    });
  });

  it("nilai maksimum memakai P = 90 dan teks putih", () => {
    const style = heatStyle(10, 10);
    expect(style.background).toBe(
      "color-mix(in oklch, var(--viz-seq) 90%, transparent)",
    );
    expect(style.color).toBe("white");
  });

  it("nilai kecil memakai teks gelap", () => {
    const style = heatStyle(1, 10);
    expect(style.background).toContain("20%");
    expect(style.color).toBe("var(--foreground)");
  });
});
