import { describe, expect, it } from "vitest";
import type { ReportKpi, ReportSummary } from "../../shared/types";
import {
  biggestMover,
  buildMemberHealth,
  buildTasks,
  primaryInsight,
  resolveDashboardRole,
} from "../../src/lib/dashboard-insights";

const zero: ReportKpi = {
  projects_handled: 0,
  close_won: 0,
  close_lost: 0,
  poc: 0,
  bundle: 0,
  pipeline_count: 0,
  pipeline_value_idr: 0,
  pipeline_value_usd: 0,
  win_rate: null,
};

function person(id: string, short: string) {
  return { id, short_name: short, full_name: `${short} Lengkap`, active: true };
}

function report(partial: Partial<ReportSummary> = {}): ReportSummary {
  return {
    month: "2026-12",
    previous_month: "2026-11",
    kpi: zero,
    kpi_delta: null,
    trend: [],
    funnel: [],
    by_tenant: null,
    by_division: null,
    breakdown: {
      rows: [],
      total: {
        personnel: person("total", "Total"),
        projects_handled: 0,
        stages: {} as never,
      },
    },
    productivity: { weeks: [], series: [] },
    cert_recap: { rows: [], total: {} as never },
    attention: { stale: [], poc_too_long: [], expiring_certs: [] },
    ...partial,
  };
}

const staleA = {
  id: "p1",
  customer_name: "Bank A",
  owner_id: "a",
  owner_short_name: "Ani",
  days: 40,
};

describe("buildTasks", () => {
  it("menggabungkan stale, POC, dan sertifikat", () => {
    const tasks = buildTasks({
      stale: [staleA],
      poc_too_long: [{ ...staleA, id: "p2", days: 70 }],
      expiring_certs: [
        {
          id: "c1",
          personnel_short_name: "Ani",
          name: "VMCE",
          expiry: "2027-01-10",
        },
      ],
    });
    expect(tasks.map((t) => t.kind)).toEqual(["stale", "poc", "cert"]);
    expect(tasks[0]?.projectId).toBe("p1");
    expect(tasks[2]?.due).toBe("2027-01-10");
  });
});

describe("buildMemberHealth", () => {
  it("menggabungkan baris per tim, menghitung stale dan aktivitas, yang bermasalah dulu", () => {
    const rows = [
      {
        personnel: { ...person("a", "Ani"), active_member: true },
        tenant: { id: "t1", name: "T1" },
        projects_handled: 3,
        stages: {} as never,
      },
      {
        personnel: { ...person("a", "Ani"), active_member: true },
        tenant: { id: "t2", name: "T2" },
        projects_handled: 2,
        stages: {} as never,
      },
      {
        personnel: { ...person("b", "Budi"), active_member: true },
        tenant: { id: "t1", name: "T1" },
        projects_handled: 4,
        stages: {} as never,
      },
    ];
    const health = buildMemberHealth(
      report({
        breakdown: { rows, total: report().breakdown.total },
        productivity: {
          weeks: [
            { start: "2026-12-01", end: "2026-12-07" },
            { start: "2026-12-08", end: "2026-12-14" },
          ],
          series: [{ personnel_id: "b", short_name: "Budi", counts: [2, 3] }],
        },
        attention: {
          stale: [{ ...staleA, owner_id: "b" }],
          poc_too_long: [],
          expiring_certs: [],
        },
      }),
    );
    expect(
      health.map((m) => [m.shortName, m.projects, m.stale, m.activities]),
    ).toEqual([
      ["Budi", 4, 1, 5],
      ["Ani", 5, 0, 0],
    ]);
  });
});

describe("biggestMover", () => {
  it("memilih perubahan mutlak terbesar, null bila tak ada", () => {
    expect(biggestMover(null)).toBeNull();
    expect(
      biggestMover({ ...zero, close_won: 2, close_lost: -5 }),
    ).toMatchObject({
      key: "close_lost",
      value: -5,
    });
    expect(biggestMover(zero)).toBeNull();
  });
});

describe("primaryInsight", () => {
  it("staff: project tertahan paling lama", () => {
    const insight = primaryInsight(
      "staff",
      report({
        attention: { stale: [staleA], poc_too_long: [], expiring_certs: [] },
      }),
    );
    expect(insight.tone).toBe("attention");
    expect(insight.title).toBe("1 project menunggu update");
    expect(insight.action?.search).toEqual({ status: "needs_update" });
  });

  it("SPV: anggota dengan project tanpa update paling banyak", () => {
    const rows = [
      {
        personnel: { ...person("a", "Ani"), active_member: true },
        tenant: { id: "t1", name: "T1" },
        projects_handled: 3,
        stages: {} as never,
      },
    ];
    const insight = primaryInsight(
      "spv",
      report({
        breakdown: { rows, total: report().breakdown.total },
        attention: { stale: [staleA], poc_too_long: [], expiring_certs: [] },
      }),
    );
    expect(insight.title).toContain("Ani");
    expect(insight.action?.search).toEqual({
      tps: "a",
      status: "needs_update",
    });
  });

  it("Close Lost yang naik bukan kabar baik", () => {
    const insight = primaryInsight(
      "executive",
      report({ kpi_delta: { ...zero, close_lost: 4 } }),
    );
    expect(insight).toMatchObject({
      tone: "attention",
      title: "Close Lost naik 4 dari bulan lalu",
    });
    expect(biggestMover({ ...zero, close_lost: -2 })?.improving).toBe(true);
  });

  it("eksekutif: KPI yang paling berubah", () => {
    const insight = primaryInsight(
      "executive",
      report({ kpi_delta: { ...zero, close_won: 3 } }),
    );
    expect(insight).toMatchObject({
      tone: "good",
      title: "Close Won naik 3 dari bulan lalu",
    });
  });

  it("tanpa masalah: insight positif", () => {
    expect(primaryInsight("staff", report()).tone).toBe("good");
  });
});

describe("resolveDashboardRole", () => {
  it("default per role, GM/Admin eksekutif", () => {
    expect(resolveDashboardRole("staff", undefined)).toBe("staff");
    expect(resolveDashboardRole("spv", undefined)).toBe("spv");
    expect(resolveDashboardRole("manager", undefined)).toBe("manager");
    expect(resolveDashboardRole("gm", undefined)).toBe("executive");
    expect(resolveDashboardRole("admin", undefined)).toBe("executive");
  });

  it("pratinjau role lain hanya untuk GM dan Admin", () => {
    expect(resolveDashboardRole("gm", "staff")).toBe("staff");
    expect(resolveDashboardRole("admin", "spv")).toBe("spv");
    expect(resolveDashboardRole("manager", "executive")).toBe("manager");
    expect(resolveDashboardRole("staff", "executive")).toBe("staff");
  });
});
