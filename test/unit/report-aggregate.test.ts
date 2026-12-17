// Property 12 (multi-tenant task 26): KPI gabungan sama dengan jumlah per
// Tenant. Memanggil `aggregateReport` langsung, tanpa D1.
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { STAGE_KEYS, type StageKey } from "../../shared/stages";
import type { ReportKpi, TenantRef } from "../../shared/types";
import {
  aggregateReport,
  type ReportOptions,
  type ReportProjectRow,
  type ReportRows,
  trendMonths,
} from "../../worker/services/report-aggregate";

const TODAY = "2026-11-15";
const MONTHS = ["ALL", "2026-09", "2026-10", "2026-11"] as const;
const DATES = ["2026-08-20", "2026-09-05", "2026-10-12", "2026-11-03"];
const PEOPLE = ["psn_a", "psn_b", "psn_c"];

const projectArb = fc.record({
  tenant: fc.nat({ max: 2 }),
  owner: fc.constantFrom(...PEOPLE),
  isClosed: fc.boolean(),
  dealValue: fc.integer({ min: 0, max: 1_000_000 }),
  productCount: fc.integer({ min: 0, max: 3 }),
  created: fc.constantFrom(...DATES),
  stages: fc.uniqueArray(
    fc.record({
      stage: fc.constantFrom<StageKey>(...STAGE_KEYS),
      date: fc.constantFrom(...DATES),
    }),
    { selector: (s) => s.stage, maxLength: 4 },
  ),
});

type ProjectSpec = typeof projectArb extends fc.Arbitrary<infer T> ? T : never;

function buildRows(tenants: TenantRef[], specs: ProjectSpec[]): ReportRows {
  const projects: ReportProjectRow[] = specs.map((spec, i) => ({
    id: `prj_${i}`,
    tenantId: (tenants[spec.tenant % tenants.length] as TenantRef).id,
    ownerId: spec.owner,
    customerName: `Customer ${i}`,
    isClosed: spec.isClosed,
    currentStage: spec.stages.at(-1)?.stage ?? null,
    dealValue: spec.dealValue,
    dealCurrency: "USD",
    pocStart: null,
    pocEnd: null,
    createdAt: Date.parse(`${spec.created}T09:00:00+07:00`),
    productCount: spec.productCount,
  }));
  return {
    projects,
    stages: specs.flatMap((spec, i) =>
      spec.stages.map((s) => ({ projectId: `prj_${i}`, ...s })),
    ),
    activities: [],
    certs: [],
    personnel: PEOPLE.map((id) => ({
      id,
      shortName: id,
      fullName: id,
      active: true,
      role: "staff",
    })),
    activeMembers: tenants.flatMap((t) =>
      PEOPLE.map((personnelId) => ({ tenantId: t.id, personnelId })),
    ),
    certOwnerTenants: [],
  };
}

/** Baris satu Tenant saja. */
function onlyTenant(rows: ReportRows, tenantId: string): ReportRows {
  const projects = rows.projects.filter((p) => p.tenantId === tenantId);
  const ids = new Set(projects.map((p) => p.id));
  return {
    ...rows,
    projects,
    stages: rows.stages.filter((s) => ids.has(s.projectId)),
    activities: rows.activities.filter((a) => a.tenantId === tenantId),
    activeMembers: rows.activeMembers.filter((m) => m.tenantId === tenantId),
    certOwnerTenants: rows.certOwnerTenants.filter(
      (m) => m.tenantId === tenantId,
    ),
  };
}

function options(tenants: TenantRef[]): ReportOptions {
  return {
    today: TODAY,
    staleDays: 14,
    pocWarnDays: 30,
    scopeTps: null,
    tenants,
  };
}

const COUNT_KEYS = [
  "projects_handled",
  "close_won",
  "close_lost",
  "poc",
  "bundle",
  "pipeline_count",
  "pipeline_value_usd",
] as const satisfies readonly (keyof ReportKpi)[];

describe("aggregateReport lintas Tenant", () => {
  // Feature: multi-tenant, Property 12: KPI gabungan sama dengan jumlah per Tenant
  it("KPI gabungan = jumlah by_tenant, by_tenant = laporan Tenant itu saja, Win Rate dihitung ulang", () => {
    fc.assert(
      fc.property(
        fc.uniqueArray(fc.string({ minLength: 1, maxLength: 6 }), {
          minLength: 2,
          maxLength: 3,
        }),
        fc.array(projectArb, { maxLength: 12 }),
        fc.constantFrom(...MONTHS),
        (names, specs, month) => {
          const tenants = names.map((name, i) => ({ id: `tnt_${i}`, name }));
          const rows = buildRows(tenants, specs);
          const report = aggregateReport(rows, month, options(tenants));

          const byTenant = report.by_tenant;
          expect(byTenant).not.toBeNull();
          if (byTenant === null) return;
          // Urut nama Tenant, satu entri per Tenant terpilih.
          const sorted = [...tenants].sort(
            (a, b) =>
              a.name.localeCompare(b.name, "id") || a.id.localeCompare(b.id),
          );
          expect(byTenant.map((entry) => entry.tenant)).toEqual(sorted);

          for (const key of COUNT_KEYS) {
            const sum = byTenant.reduce(
              (acc, entry) => acc + entry.kpi[key],
              0,
            );
            expect(report.kpi[key], key).toBe(sum);
          }
          for (const entry of byTenant) {
            const alone = aggregateReport(
              onlyTenant(rows, entry.tenant.id),
              month,
              options([entry.tenant]),
            );
            expect(entry.kpi).toEqual(alone.kpi);
            // Laporan satu Tenant tidak punya by_tenant.
            expect(alone.by_tenant).toBeNull();
          }
          const { close_won: won, close_lost: lost } = report.kpi;
          expect(report.kpi.win_rate).toBe(
            won + lost > 0 ? won / (won + lost) : null,
          );
          // Setiap baris breakdown membawa Tenant terpilih.
          const ids = new Set(tenants.map((t) => t.id));
          for (const row of report.breakdown.rows) {
            expect(ids.has(row.tenant.id)).toBe(true);
          }
        },
      ),
      { numRuns: 100 },
    );
  });
});

describe("pipeline value per mata uang", () => {
  it("project open dijumlah terpisah untuk Rupiah dan USD, project closed tidak dihitung", () => {
    const tenants = [{ id: "tnt_0", name: "Tim" }];
    const base = {
      tenant: 0,
      owner: "psn_a",
      productCount: 1,
      created: "2026-10-12",
      stages: [],
    };
    const rows = buildRows(tenants, [
      { ...base, isClosed: false, dealValue: 1_000_000_000 },
      { ...base, isClosed: false, dealValue: 50_000 },
      { ...base, isClosed: true, dealValue: 70_000 },
    ]);
    const currencies = ["IDR", "USD", "USD"] as const;
    const projects = rows.projects.map((project, i) => ({
      ...project,
      dealCurrency: currencies[i] ?? "USD",
    }));

    const report = aggregateReport(
      { ...rows, projects },
      "ALL",
      options(tenants),
    );

    expect(report.kpi.pipeline_value_idr).toBe(1_000_000_000);
    expect(report.kpi.pipeline_value_usd).toBe(50_000);
    expect(report.kpi.pipeline_count).toBe(2);
  });
});

function trendFixture() {
  const tenants: TenantRef[] = [{ id: "tnt_a", name: "A" }];
  const rows = buildRows(tenants, [
    {
      tenant: 0,
      owner: "psn_a",
      isClosed: true,
      dealValue: 100,
      productCount: 1,
      created: "2026-01-10",
      stages: [
        { stage: "presentation", date: "2026-01-10" },
        { stage: "close_won", date: "2026-03-02" },
      ],
    },
  ]);
  return { rows, tenants };
}

describe("trend", () => {
  it("trendMonths melintasi pergantian tahun", () => {
    expect(trendMonths("2026-02", 3)).toEqual([
      "2025-12",
      "2026-01",
      "2026-02",
    ]);
  });

  it("enam bulan berakhir di bulan terpilih, bulan terakhir sama dengan kpi", () => {
    const { rows, tenants } = trendFixture();
    const report = aggregateReport(rows, "2026-03", options(tenants));
    expect(report.trend.map((point) => point.month)).toEqual([
      "2025-10",
      "2025-11",
      "2025-12",
      "2026-01",
      "2026-02",
      "2026-03",
    ]);
    expect(report.trend.at(-1)?.kpi).toEqual(report.kpi);
  });
});

describe("by_division", () => {
  const tenants: TenantRef[] = [
    { id: "tnt_tps1", name: "TPS 1" },
    { id: "tnt_tps2", name: "TPS 2" },
    { id: "tnt_ps1", name: "PS 1" },
  ];
  const divisions = {
    tnt_tps1: "tps",
    tnt_tps2: "tps",
    tnt_ps1: "ps",
  } as const;

  it("KPI per divisi = jumlah by_tenant divisinya, Win Rate dihitung ulang, tren berakhir di kpi", () => {
    fc.assert(
      fc.property(
        fc.array(projectArb, { maxLength: 14 }),
        fc.constantFrom(...MONTHS),
        (specs, month) => {
          const rows = buildRows(tenants, specs);
          const report = aggregateReport(rows, month, {
            ...options(tenants),
            divisions,
          });
          const byDivision = report.by_division;
          expect(byDivision?.map((row) => row.division)).toEqual(["tps", "ps"]);
          for (const row of byDivision ?? []) {
            const ids = new Set(row.tenants.map((t) => t.id));
            const parts = (report.by_tenant ?? []).filter((t) =>
              ids.has(t.tenant.id),
            );
            for (const key of COUNT_KEYS) {
              expect(row.kpi[key]).toBe(
                parts.reduce((sum, part) => sum + part.kpi[key], 0),
              );
            }
            const decided = row.kpi.close_won + row.kpi.close_lost;
            expect(row.kpi.win_rate).toBe(
              decided === 0 ? null : row.kpi.close_won / decided,
            );
            expect(row.trend.map((p) => p.month)).toEqual(
              report.trend.map((p) => p.month),
            );
            if (month !== "ALL") expect(row.trend.at(-1)?.kpi).toEqual(row.kpi);
            expect(row.members).toBe(PEOPLE.length);
          }
          const staleSum = (byDivision ?? []).reduce(
            (sum, row) => sum + row.stale,
            0,
          );
          expect(staleSum).toBe(report.attention.stale.length);
        },
      ),
      { numRuns: 60 },
    );
  });

  it("null bila semua Tenant terpilih satu divisi atau divisi tidak diberikan", () => {
    const rows = buildRows(tenants, []);
    const tpsOnly = tenants.slice(0, 2);
    expect(
      aggregateReport(buildRows(tpsOnly, []), "ALL", {
        ...options(tpsOnly),
        divisions,
      }).by_division,
    ).toBeNull();
    expect(
      aggregateReport(rows, "ALL", options(tenants)).by_division,
    ).toBeNull();
  });
});

describe("deal bersama (satu baris per divisi)", () => {
  const tenants: TenantRef[] = [
    { id: "tnt_tps", name: "TPS 1" },
    { id: "tnt_ps", name: "PS 1" },
  ];

  /** Satu project open TPS (owner psn_a) yang diikuti PS (owner psn_b). */
  function sharedRows(): ReportRows {
    const base = buildRows(tenants, [
      {
        tenant: 0,
        owner: "psn_a",
        isClosed: false,
        dealValue: 500,
        productCount: 2,
        created: "2026-11-03",
        stages: [{ stage: "poc", date: "2026-11-03" }],
      },
    ]);
    const origin = base.projects[0] as ReportProjectRow;
    return {
      ...base,
      projects: [origin, { ...origin, tenantId: "tnt_ps", ownerId: "psn_b" }],
    };
  }

  it("total sekali per project, by_tenant dan breakdown mengkredit kedua divisi", () => {
    const report = aggregateReport(sharedRows(), "2026-11", {
      ...options(tenants),
      divisions: { tnt_tps: "tps", tnt_ps: "ps" },
    });
    expect(report.kpi.projects_handled).toBe(1);
    expect(report.kpi.poc).toBe(1);
    expect(report.kpi.bundle).toBe(1);
    expect(report.kpi.pipeline_count).toBe(1);
    expect(report.kpi.pipeline_value_usd).toBe(500);
    expect(report.by_tenant?.map((row) => row.kpi.projects_handled)).toEqual([
      1, 1,
    ]);
    const credited = report.breakdown.rows
      .filter((row) => row.projects_handled > 0)
      .map((row) => `${row.tenant.id}:${row.personnel.id}`)
      .sort();
    expect(credited).toEqual(["tnt_ps:psn_b", "tnt_tps:psn_a"]);
    expect(report.by_division?.map((row) => row.kpi.projects_handled)).toEqual([
      1, 1,
    ]);
  });

  it("Dashboard Saya owner divisi yang bergabung ikut menghitung deal itu", () => {
    const report = aggregateReport(sharedRows(), "2026-11", {
      ...options(tenants),
      scopeTps: "psn_b",
    });
    expect(report.kpi.projects_handled).toBe(1);
  });

  it("daftar perlu perhatian menyebut deal bersama sekali", () => {
    const rows = sharedRows();
    const report = aggregateReport(rows, "ALL", {
      ...options(tenants),
      // Last update 2026-11-03, hari ini 2026-11-15: lewat batas 7 hari.
      staleDays: 7,
    });
    expect(report.attention.stale.map((item) => item.id)).toEqual([
      rows.projects[0]?.id,
    ]);
  });
});
