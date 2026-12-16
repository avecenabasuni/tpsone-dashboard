// Property 13 (design.md multi-tenant): rekap AI sama dengan dashboard.
// Setiap iterasi membuat Tenant, personnel, dan data baru, lalu membandingkan
// hasil tool dengan `reportSummary` untuk ServiceCtx yang sama.
import { env } from "cloudflare:workers";
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { STAGE_KEYS, type StageKey } from "../../shared/stages";
import type { TenantScope } from "../../shared/types";
import { createDbTools } from "../../worker/ai/tools/db";
import { getDb, schema } from "../../worker/db/client";
import { reportSummary } from "../../worker/services/reports";
import { loadTeam } from "../../worker/services/team";
import { createTestActor, type TestActor } from "../helpers/create-test-actor";
import { d1Runs } from "../helpers/fc-runs";
import { createServiceCtxForTest, orgScopeFor } from "../helpers/service-ctx";
import { insertTenant } from "../helpers/tenant-fixtures";

const execOptions = { toolCallId: "test", messages: [] } as never;

const OPEN_STAGES = STAGE_KEYS.filter(
  (k) => k !== "close_won" && k !== "close_lost",
);
const STAGE_DATES = ["2026-04-06", "2026-04-20", "2026-05-04", "2026-05-18"];
const MONTHS = ["ALL", "2026-04", "2026-05"] as const;

type ProjectSpec = {
  stages: StageKey[];
  close: "close_won" | "close_lost" | null;
  dealValue: number;
  dateOffset: number;
};
type TenantSpec = {
  projects: ProjectSpec[];
  activities: number;
  certs: { status: "pass" | "planned"; date: string }[];
};

const projectArb: fc.Arbitrary<ProjectSpec> = fc.record({
  stages: fc.uniqueArray(fc.constantFrom(...OPEN_STAGES), {
    minLength: 1,
    maxLength: 4,
  }),
  close: fc.constantFrom<ProjectSpec["close"]>(null, "close_won", "close_lost"),
  dealValue: fc.integer({ min: 0, max: 500_000 }),
  dateOffset: fc.integer({ min: 0, max: STAGE_DATES.length - 1 }),
});

const tenantArb: fc.Arbitrary<TenantSpec> = fc.record({
  projects: fc.array(projectArb, { maxLength: 3 }),
  activities: fc.integer({ min: 0, max: 2 }),
  certs: fc.array(
    fc.record({
      status: fc.constantFrom("pass" as const, "planned" as const),
      date: fc.constantFrom("2026-04-03", "2026-05-09", "2026-05-25"),
    }),
    { maxLength: 2 },
  ),
});

const datasetArb = fc.record({
  tenants: fc.array(tenantArb, { minLength: 2, maxLength: 3 }),
  selectedMask: fc.array(fc.boolean(), { minLength: 3, maxLength: 3 }),
  month: fc.constantFrom(...MONTHS),
  byStaff: fc.boolean(),
  staffPick: fc.integer({ min: 0, max: 2 }),
});

let iteration = 0;

async function seedTenant(
  spec: TenantSpec,
  tenantId: string,
  staff: TestActor,
): Promise<void> {
  iteration += 1;
  const db = getDb(env);
  const now = Date.now();
  const owner = staff.actor.personnelId;
  const tag = `pb13_${iteration}_${crypto.randomUUID().slice(0, 8)}`;
  const customerId = `cus_${tag}`;
  await db.insert(schema.customers).values({
    id: customerId,
    name: `Customer ${tag}`,
    normalizedName: `customer ${tag}`,
    createdBy: owner,
    createdAt: now,
    updatedAt: now,
  });
  for (const [i, project] of spec.projects.entries()) {
    const projectId = `prj_${tag}_${i}`;
    const stages: StageKey[] = [...project.stages];
    if (project.close) stages.push(project.close);
    stages.sort((a, b) => STAGE_KEYS.indexOf(a) - STAGE_KEYS.indexOf(b));
    const last = stages.at(-1) as StageKey;
    await db.insert(schema.projects).values({
      id: projectId,
      customerId,
      ownerId: owner,
      dealValue: project.dealValue,
      currentStage: last,
      isClosed: project.close !== null,
      createdBy: owner,
      createdAt: now,
      updatedAt: now,
      tenantId,
    });
    for (const [j, stage] of stages.entries()) {
      const date =
        STAGE_DATES[
          Math.min(STAGE_DATES.length - 1, project.dateOffset + (j % 2))
        ] ?? "2026-05-04";
      await db.insert(schema.projectStages).values({
        id: `stg_${tag}_${i}_${j}`,
        projectId,
        stage,
        date,
        createdBy: owner,
        createdAt: now,
        tenantId,
      });
    }
  }
  for (let i = 0; i < spec.activities; i += 1) {
    await db.insert(schema.activities).values({
      id: `act_${tag}_${i}`,
      personnelId: owner,
      typeId: "meeting",
      date: "2026-05-05",
      summary: `Aktivitas ${tag}`,
      source: "manual",
      createdBy: owner,
      createdAt: now,
      updatedAt: now,
      tenantId,
    });
  }
  for (const [i, cert] of spec.certs.entries()) {
    await db.insert(schema.certifications).values({
      id: `crt_${tag}_${i}`,
      personnelId: owner,
      issuer: "PearsonVue",
      name: `Sertifikasi ${tag} ${i}`,
      kind: "certification",
      status: cert.status,
      date: cert.date,
      expiry: null,
      createdAt: now,
      updatedAt: now,
    });
  }
}

describe("rekap AI sama dengan dashboard", () => {
  // Feature: multi-tenant, Property 13: Jawaban rekap AI sama dengan dashboard
  it("funnel_summary dan cert_summary.cert_recap sama dengan reportSummary untuk ctx yang sama", async () => {
    await fc.assert(
      fc.asyncProperty(datasetArb, async (dataset) => {
        const tenantIds: string[] = [];
        const staffs: TestActor[] = [];
        for (const spec of dataset.tenants) {
          const tenantId = await insertTenant();
          const staff = await createTestActor({
            role: "staff",
            memberships: [{ tenantId }],
          });
          await seedTenant(spec, tenantId, staff);
          tenantIds.push(tenantId);
          staffs.push(staff);
        }
        const manager = await createTestActor({
          role: "manager",
          memberships: tenantIds.map((tenantId) => ({ tenantId })),
        });

        let selected = tenantIds.filter((_, i) => dataset.selectedMask[i]);
        if (selected.length === 0) selected = [tenantIds[0] as string];
        const scope: TenantScope = {
          access: tenantIds.map((id) => ({ id, name: id })),
          selected,
          memberships: tenantIds.map((tenantId) => ({
            tenantId,
            isTenantAdmin: false,
          })),
        };
        // Manager membawahi semua staff dataset, jadi jangkauannya mencakup
        // seluruh data di Tenant terpilih.
        const ctx = createServiceCtxForTest(manager.actor, {
          tenants: scope,
          source: "ai",
          org: orgScopeFor(
            manager.actor,
            staffs.map((s) => s.actor.personnelId),
          ),
        });
        const team = await loadTeam(ctx);
        const tools = createDbTools(ctx, team);

        const staffIndex = dataset.staffPick % staffs.length;
        const staff = staffs[staffIndex] as TestActor;
        const staffSelected = selected.includes(
          tenantIds[staffIndex] as string,
        );
        const tpsEmail = dataset.byStaff ? staff.actor.email : undefined;
        const tpsId =
          dataset.byStaff && staffSelected
            ? staff.actor.personnelId
            : undefined;

        const args = { month: dataset.month, tps_email: tpsEmail };
        const funnel = await tools.funnel_summary.execute?.(
          { ...args },
          execOptions,
        );
        const certs = await tools.cert_summary.execute?.(
          { ...args, expiring_within_days: 90 },
          execOptions,
        );

        if (dataset.byStaff && !staffSelected) {
          // Staff di luar pilihan tidak ada di tim: tidak ditemukan.
          expect(funnel).toMatchObject({ ok: false, code: "not_found" });
          expect(certs).toMatchObject({ ok: false, code: "not_found" });
          return;
        }

        const dashboard = await reportSummary(ctx, {
          month: dataset.month,
          tps: tpsId,
        });
        expect(funnel).toMatchObject({ ok: true });
        expect(certs).toMatchObject({ ok: true });
        const f = funnel as Record<string, unknown>;
        expect(f.month).toEqual(dashboard.month);
        expect(f.kpi).toEqual(dashboard.kpi);
        expect(f.kpi_delta).toEqual(dashboard.kpi_delta);
        expect(f.funnel).toEqual(dashboard.funnel);
        expect(f.breakdown).toEqual(dashboard.breakdown);
        expect((certs as Record<string, unknown>).cert_recap).toEqual(
          dashboard.cert_recap,
        );
      }),
      { numRuns: d1Runs() },
    );
  }, 120_000);
});
