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
