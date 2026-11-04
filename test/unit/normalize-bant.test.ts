import { describe, expect, it } from "vitest";
import { bantTooltip, bantTotal } from "../../shared/bant";
import { normalizeName } from "../../shared/normalize";
import { projectCreateSchema } from "../../shared/schemas/project";
import {
  buildContainsPattern,
  D1_LIKE_MAX_BYTES,
  truncateUtf8,
} from "../../worker/db/like";

describe("normalizeName", () => {
  it('"PT. Bukit Asam Tbk" dan "bukit asam" menjadi nilai yang sama', () => {
    expect(normalizeName("PT. Bukit Asam Tbk")).toBe("bukit asam");
    expect(normalizeName("bukit asam")).toBe("bukit asam");
  });

  it("merapikan spasi berlebih dan menghapus tanda baca", () => {
    expect(normalizeName("  Fastrata   Buana, ")).toBe("fastrata buana");
    expect(normalizeName("PT Indo-Tech (Persero)")).toBe("indo tech persero");
  });

  it("tanda baca tanpa spasi tetap menjadi pemisah kata", () => {
    expect(normalizeName("PT.Bukit Asam")).toBe("bukit asam");
    expect(normalizeName("Bukit-Asam")).toBe("bukit asam");
    expect(normalizeName("A&B")).toBe("a b");
  });

  it("apostrof dihapus tanpa menjadi spasi", () => {
    expect(normalizeName("McDonald's")).toBe("mcdonalds");
  });

  it("hanya mengabaikan kata pt/tbk utuh, bukan potongan kata", () => {
    expect(normalizeName("Ptolemy Tbkx")).toBe("ptolemy tbkx");
  });

  it("nama yang hanya berisi PT/Tbk menjadi kosong", () => {
    expect(normalizeName("PT. Tbk.")).toBe("");
  });
});

describe("BANT", () => {
  it("total adalah jumlah empat komponen", () => {
    expect(
      bantTotal({
        bant_budget: 25,
        bant_authority: 0,
        bant_need: 25,
        bant_timeline: 25,
      }),
    ).toBe(75);
    expect(
      bantTotal({
        bant_budget: 0,
        bant_authority: 0,
        bant_need: 0,
        bant_timeline: 0,
      }),
    ).toBe(0);
  });

  it("tooltip mengikuti Legend", () => {
    expect(bantTooltip("bant_budget")).toBe(
      "Budget: 0 = Belum ada budget, 25 = Ada budget",
    );
  });

  it("schema hanya menerima 0 atau 25", () => {
    const base = {
      customer_id: "c1",
      product_ids: ["p1"],
      sales_person_id: "s1",
    };
    expect(
      projectCreateSchema.safeParse({ ...base, bant_need: 25 }).success,
    ).toBe(true);
    expect(
      projectCreateSchema.safeParse({ ...base, bant_need: 10 }).success,
    ).toBe(false);
  });
});

describe("pola LIKE", () => {
  const bytes = (value: string) => new TextEncoder().encode(value).length;

  it("meng-escape %, _, dan \\", () => {
    expect(buildContainsPattern("50%_a\\b")).toBe("%50\\%\\_a\\\\b%");
  });

  it("memotong per byte UTF-8, bukan per karakter", () => {
    expect(truncateUtf8("éééé", 5)).toBe("éé");
    const pattern = buildContainsPattern("é".repeat(80));
    expect(bytes(pattern)).toBeLessThanOrEqual(D1_LIKE_MAX_BYTES);
    expect(pattern).toBe(`%${"é".repeat(24)}%`);
  });

  it("tidak memisahkan karakter escape dari karakter yang di-escape", () => {
    const pattern = buildContainsPattern(`${"a".repeat(47)}%`);
    expect(pattern).toBe(`%${"a".repeat(47)}%`);
    expect(bytes(pattern)).toBeLessThanOrEqual(D1_LIKE_MAX_BYTES);
  });
});
