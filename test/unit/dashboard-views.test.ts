import { describe, expect, it } from "vitest";
import type { InsightsResponse } from "../../shared/types";
import {
  brandProgress,
  compare,
  dashboardDivisions,
  dealSearch,
  divisionOptions,
  isFutureQuarter,
  parseQuarter,
  percentText,
  quarterKey,
  ratio,
  resolveDivision,
  shiftQuarter,
} from "../../src/lib/dashboard-views";

describe("divisi dashboard", () => {
  it("mengikuti tim yang dipilih", () => {
    expect(resolveDivision("staff", ["ps"], undefined)).toBe("ps");
    expect(resolveDivision("staff", ["tps"], undefined)).toBe("tps");
    expect(resolveDivision("staff", ["tps"], "ps")).toBe("tps");
    expect(divisionOptions("spv", ["tps", "ps", "tps"])).toEqual(["ps", "tps"]);
  });

  it("gabungan hanya untuk eksekutif, dan jadi bawaannya", () => {
    expect(resolveDivision("executive", ["tps", "ps"], undefined)).toBe("all");
    expect(resolveDivision("executive", ["tps", "ps"], "tps")).toBe("tps");
    expect(resolveDivision("manager", ["tps", "ps"], "all")).toBe("ps");
    expect(divisionOptions("executive", ["tps"])).toEqual(["all", "tps"]);
  });

  it("Marketing punya dashboard sendiri dan tidak masuk gabungan", () => {
    expect(divisionOptions("executive", ["marketing", "tps", "ps"])).toEqual([
      "all",
      "ps",
      "tps",
      "marketing",
    ]);
    expect(resolveDivision("staff", ["marketing"], undefined)).toBe(
      "marketing",
    );
    // Hanya Marketing yang dipilih: gabungan PS dan TPS akan kosong.
    expect(divisionOptions("executive", ["marketing"])).toEqual(["marketing"]);
    expect(divisionOptions("executive", [])).toEqual(["all"]);
    expect(resolveDivision("spv", ["ps", "marketing"], undefined)).toBe("ps");
  });

  it("Marketing ditawarkan tanpa harus dicentang di pemilih tim", () => {
    const access = [
      { id: "p", division: "ps" as const },
      { id: "t", division: "tps" as const },
      { id: "m", division: "marketing" as const },
    ];
    expect(dashboardDivisions(access, ["p"])).toEqual(["ps", "marketing"]);
    expect(dashboardDivisions(access, ["m"])).toEqual(["marketing"]);
    expect(dashboardDivisions(access.slice(0, 2), ["t"])).toEqual(["tps"]);
  });
});

describe("kuartal", () => {
  it("memakai kuartal berjalan bila URL kosong atau rusak", () => {
    const today = "2026-12-22";
    expect(parseQuarter(undefined, today)).toEqual({ year: 2026, quarter: 4 });
    expect(parseQuarter("2027-Q9", today)).toEqual({ year: 2026, quarter: 4 });
    expect(parseQuarter("2027-Q1", today)).toEqual({ year: 2027, quarter: 1 });
  });

  it("bergeser melewati batas tahun", () => {
    const next = shiftQuarter({ year: 2026, quarter: 4 }, 1);
    expect(quarterKey(next)).toBe("2027-Q1");
    expect(quarterKey(shiftQuarter(next, -5))).toBe("2025-Q4");
  });
});

describe("isFutureQuarter", () => {
  it("hanya benar untuk kuartal setelah hari ini", () => {
    const today = "2026-12-22";
    expect(isFutureQuarter({ year: 2027, quarter: 1 }, today)).toBe(true);
    expect(isFutureQuarter({ year: 2026, quarter: 4 }, today)).toBe(false);
    expect(isFutureQuarter({ year: 2026, quarter: 1 }, today)).toBe(false);
  });
});

describe("compare", () => {
  const show = (value: number) => `${value}`;

  it("membedakan arah dan baik buruknya", () => {
    expect(compare(5, 3, show)).toEqual({
      direction: "up",
      tone: "good",
      text: "Naik 2 dari kuartal lalu",
    });
    expect(compare(5, 3, show, "down")?.tone).toBe("bad");
    expect(compare(1, 3, show, "down")?.tone).toBe("good");
    expect(compare(3, 3, show)?.tone).toBe("neutral");
  });

  it("tanpa pembanding tidak menampilkan apa pun", () => {
    expect(compare(null, 3, show)).toBeNull();
    expect(compare(3, null, show)).toBeNull();
  });

  it("persentase tanpa pembagi bukan 0%", () => {
    expect(percentText(ratio(0, 0))).toBe("–");
    expect(percentText(ratio(1, 3))).toBe("33%");
  });
});

describe("dealSearch", () => {
  it("membawa cakupan dashboard ke Funnel", () => {
    const period = { year: 2026, quarter: 4 };
    expect(dealSearch(period, { focus: "poc" })).toEqual({ focus: "poc" });
    expect(
      dealSearch({ ...period, division: "ps", owner: "a" }, { status: "open" }),
    ).toEqual({ team: "ps", tps: "a", status: "open" });
    // Klik satu orang menang atas pemilik dari cakupan.
    expect(dealSearch({ ...period, owner: "a" }, { tps: "b" })).toEqual({
      tps: "b",
    });
  });
});

describe("brandProgress", () => {
  const pair = (usd: number) => ({ idr: usd * 10, usd });
  const brand = (
    name: string,
    target: number,
    won: number,
    forecast: number,
  ) => ({
    name,
    target: pair(target),
    won: pair(won),
    forecast: pair(forecast),
  });

  it("mengurutkan menurut target dan menghitung sisa setelah forecast", () => {
    const products = [
      brand("Acme", 100, 20, 30),
      brand("Globex", 200, 150, 90),
      brand("Tanpa target", 0, 40, 0),
    ] as InsightsResponse["products"];
    expect(brandProgress(products, "USD")).toEqual([
      { name: "Globex", target: 200, won: 150, forecast: 90, gap: 0 },
      { name: "Acme", target: 100, won: 20, forecast: 30, gap: 50 },
    ]);
    expect(brandProgress(products, "IDR")[1]?.gap).toBe(500);
  });
});
