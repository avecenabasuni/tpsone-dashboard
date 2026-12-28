import { describe, expect, it } from "vitest";
import { heatStyle } from "../../src/lib/heat";

describe("heatStyle", () => {
  it("nilai 0 memakai gaya kosong (muted)", () => {
    expect(heatStyle(0, 10)).toEqual({
      background: "var(--muted)",
      color: "var(--muted-foreground)",
    });
  });

  it("nilai maksimum memakai P = 90 dan teks sesuai tema", () => {
    const style = heatStyle(10, 10);
    expect(style.background).toBe(
      "color-mix(in srgb, var(--heat-peak) 90%, var(--card-solid))",
    );
    expect(style.color).toBe("var(--foreground)");
  });

  it("nilai kecil memakai teks sesuai tema", () => {
    const style = heatStyle(1, 10);
    expect(style.background).toContain("20%");
    expect(style.color).toBe("var(--foreground)");
  });
});
