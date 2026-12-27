import { describe, expect, it } from "vitest";
import { chartSpecSchema } from "../../shared/schemas/chart";
import { chartFileName, chartToCsv } from "../../src/lib/chart-export";

const base = {
  type: "bar" as const,
  title: "Project per bulan",
  categories: ["Okt", "Nov", "Des"],
  series: [{ name: "Project", values: [3, 5, null] }],
};

describe("chartSpecSchema", () => {
  it("menerima spesifikasi valid dengan unit bawaan number", () => {
    const parsed = chartSpecSchema.parse(base);
    expect(parsed.unit).toBe("number");
  });

  it("jumlah nilai harus sama dengan jumlah kategori", () => {
    const result = chartSpecSchema.safeParse({
      ...base,
      series: [{ name: "Project", values: [1, 2] }],
    });
    expect(result.success).toBe(false);
  });

  it("pie hanya satu seri; maksimal 5 seri", () => {
    expect(
      chartSpecSchema.safeParse({
        ...base,
        type: "pie",
        series: [
          { name: "A", values: [1, 2, 3] },
          { name: "B", values: [1, 2, 3] },
        ],
      }).success,
    ).toBe(false);
    expect(
      chartSpecSchema.safeParse({
        ...base,
        series: Array.from({ length: 6 }, (_, i) => ({
          name: `S${i}`,
          values: [1, 2, 3],
        })),
      }).success,
    ).toBe(false);
  });
});

describe("chartToCsv", () => {
  it("mempertahankan titik tunggal, celah, nol, dan nilai negatif", () => {
    const one = chartSpecSchema.parse({
      ...base,
      type: "line",
      categories: ["Nov"],
      series: [{ name: "Project", values: [1] }],
    });
    expect(chartToCsv(one)).toContain("Nov,1\r\n");
    const gaps = chartSpecSchema.parse({
      ...base,
      type: "line",
      series: [{ name: "Project", values: [0, null, -2] }],
    });
    expect(gaps.series[0].values).toEqual([0, null, -2]);
    expect(chartToCsv(gaps)).toContain("Okt,0\r\nNov,\r\nDes,'-2\r\n");
  });
  it("BOM, header, nilai kosong, dan escape koma/kutip", () => {
    const csv = chartToCsv(
      chartSpecSchema.parse({
        ...base,
        categories: ['PT "Maju", Tbk', "Nov", "Des"],
      }),
    );
    expect(csv.startsWith("﻿Kategori,Project\r\n")).toBe(true);
    expect(csv).toContain('"PT ""Maju"", Tbk",3\r\n');
    expect(csv).toContain("Des,\r\n");
  });

  it("sel yang diawali = + - @ diberi kutip tunggal (cegah formula Excel)", () => {
    const csv = chartToCsv(
      chartSpecSchema.parse({
        ...base,
        categories: ['=HYPERLINK("x")', "+1", "@a"],
      }),
    );
    expect(csv).toContain(`"'=HYPERLINK(""x"")",3`);
    expect(csv).toContain("'+1,5");
    expect(csv).toContain("'@a,");
  });
});

describe("chartFileName", () => {
  it("slug aman dari judul", () => {
    expect(chartFileName("Pipeline TPS vs PS (Des 2026)", "png")).toBe(
      "pipeline-tps-vs-ps-des-2026.png",
    );
    expect(chartFileName("!!!", "csv")).toBe("grafik.csv");
  });
});
