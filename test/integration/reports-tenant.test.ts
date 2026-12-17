// Laporan lintas Tenant (multi-tenant task 26): `by_tenant` dan kolom Tenant
// di breakdown (Req 10.3), Dashboard Saya dengan irisan kosong (MT-11, 10.6),
// setting global sama di semua Tenant (11.1), dan batas AI global (11.3).
import { env } from "cloudflare:workers";
import { eq } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import { TENANT_HEADER } from "../../shared/tenant";
import type { ReportSummary, TenantRef } from "../../shared/types";
import { handleChat } from "../../worker/ai/chat";
import { getDb, schema } from "../../worker/db/client";
import { AppError } from "../../worker/errors";
import { api, readJson } from "../helpers/api";
import { createTestActor, type TestActor } from "../helpers/create-test-actor";
import { scriptedModel, textStep } from "../helpers/mock-model";
import { createServiceCtxForTest } from "../helpers/service-ctx";
import {
  buildTenantSide,
  insertTenant,
  moveMembership,
  type TenantSide,
} from "../helpers/tenant-fixtures";
import { AUTH_WARMUP_TIMEOUT_MS, warmUpAuth } from "../helpers/warm-up-auth";

beforeAll(warmUpAuth, AUTH_WARMUP_TIMEOUT_MS);

function headerFor(...tenantIds: string[]) {
  return { [TENANT_HEADER]: tenantIds.join(",") };
}

async function report(
  actor: TestActor,
  tenantIds: string[],
  query: string,
): Promise<ReportSummary> {
  const response = await api("GET", `/reports/summary?${query}`, {
    cookie: actor.cookie,
    headers: headerFor(...tenantIds),
  });
  expect(response.status).toBe(200);
  return readJson<ReportSummary>(response);
}

/** Project closed tambahan di Tenant itu dengan satu stage final. */
async function insertClosedProject(
  side: TenantSide,
  stage: "close_won" | "close_lost",
): Promise<string> {
  const db = getDb(env);
  const id = `prj_rt_${crypto.randomUUID()}`;
  const owner = side.staff2.actor.personnelId;
  const now = Date.now();
  await db.batch([
    db.insert(schema.projects).values({
      id,
      customerId: side.customerId,
      ownerId: owner,
      currentStage: stage,
      isClosed: true,
      createdBy: owner,
      createdAt: now,
      updatedAt: now,
      tenantId: side.tenantId,
    }),
    db.insert(schema.projectStages).values({
      id: `stg_rt_${crypto.randomUUID()}`,
      projectId: id,
      stage,
      date: "2026-05-10",
      createdBy: owner,
      createdAt: now,
      tenantId: side.tenantId,
    }),
  ]);
  return id;
}

/** Dua Tenant baru dengan nama yang urutannya pasti (Alfa sebelum Bravo). */
async function twoSides(): Promise<{ alfa: TenantSide; bravo: TenantSide }> {
  const suffix = crypto.randomUUID().slice(0, 8);
  // Bravo dibuat lebih dulu supaya urutan `by_tenant` tidak kebetulan sama
  // dengan urutan pembuatan.
  const bravo = await buildTenantSide(
    await insertTenant({ name: `Bravo ${suffix}` }),
  );
  const alfa = await buildTenantSide(
    await insertTenant({ name: `Alfa ${suffix}` }),
  );
  return { alfa, bravo };
}

async function tenantRef(side: TenantSide): Promise<TenantRef> {
  const rows = await getDb(env).select().from(schema.tenants);
  const row = rows.find((t) => t.id === side.tenantId);
  return { id: side.tenantId, name: row?.name ?? "" };
}

describe("laporan lintas Tenant (Req 10.2, 10.3, 10.4)", () => {
  it("by_tenant urut nama, KPI gabungan = jumlah per Tenant, Win Rate dihitung ulang", async () => {
    const admin = await createTestActor({ role: "manager", isAdmin: true });
    const { alfa, bravo } = await twoSides();
    // Alfa: 1 Close Won. Bravo: 2 Close Lost. Rata-rata Win Rate per Tenant
    // (1 dan 0) = 0.5, sedangkan Win Rate gabungan = 1 / 3.
    await insertClosedProject(alfa, "close_won");
    await insertClosedProject(bravo, "close_lost");
    await insertClosedProject(bravo, "close_lost");

    const both = await report(
      admin,
      [bravo.tenantId, alfa.tenantId],
      "month=ALL",
    );
    const onlyAlfa = await report(admin, [alfa.tenantId], "month=ALL");
    const onlyBravo = await report(admin, [bravo.tenantId], "month=ALL");

    expect(both.by_tenant).toEqual([
      { tenant: await tenantRef(alfa), kpi: onlyAlfa.kpi },
      { tenant: await tenantRef(bravo), kpi: onlyBravo.kpi },
    ]);
    expect(onlyAlfa.by_tenant).toBeNull();
    expect(onlyBravo.by_tenant).toBeNull();

    for (const key of [
      "projects_handled",
      "close_won",
      "close_lost",
      "poc",
      "bundle",
      "pipeline_count",
      "pipeline_value_usd",
    ] as const) {
      expect(both.kpi[key], key).toBe(onlyAlfa.kpi[key] + onlyBravo.kpi[key]);
    }
    expect(onlyAlfa.kpi.win_rate).toBe(1);
    expect(onlyBravo.kpi.win_rate).toBe(0);
    expect(both.kpi.win_rate).toBeCloseTo(1 / 3, 10);
  });

  it("by_division hanya saat Tenant terpilih lintas divisi; KPI divisi = laporan Tenant-nya", async () => {
    const admin = await createTestActor({ role: "manager", isAdmin: true });
    const { alfa, bravo } = await twoSides();
    await insertClosedProject(alfa, "close_won");
    await insertClosedProject(bravo, "close_lost");

    // Keduanya TPS (default): tidak ada perbandingan divisi.
    const sameDivision = await report(
      admin,
      [alfa.tenantId, bravo.tenantId],
      "month=ALL",
    );
    expect(sameDivision.by_division).toBeNull();

    await getDb(env)
      .update(schema.tenants)
      .set({ division: "ps" })
      .where(eq(schema.tenants.id, bravo.tenantId));
    const both = await report(
      admin,
      [alfa.tenantId, bravo.tenantId],
      "month=ALL",
    );
    const onlyAlfa = await report(admin, [alfa.tenantId], "month=ALL");
    const onlyBravo = await report(admin, [bravo.tenantId], "month=ALL");

    expect(both.by_division?.map((row) => row.division)).toEqual(["tps", "ps"]);
    const [tps, ps] = both.by_division ?? [];
    expect(tps?.tenants).toEqual([await tenantRef(alfa)]);
    expect(ps?.tenants).toEqual([await tenantRef(bravo)]);
    expect(tps?.kpi).toEqual(onlyAlfa.kpi);
    expect(ps?.kpi).toEqual(onlyBravo.kpi);
    expect(tps?.trend).toEqual(onlyAlfa.trend);
    expect(ps?.trend).toEqual(onlyBravo.trend);
    expect(onlyAlfa.by_division).toBeNull();
  });

  it("baris breakdown per pasangan (Tenant, personnel) dengan kolom tenant, termasuk staff yang pindah tim", async () => {
    const admin = await createTestActor({ role: "manager", isAdmin: true });
    const { alfa, bravo } = await twoSides();
    const moved = alfa.staff1.actor.personnelId;
    // Pindah tim dua langkah: project lama staff1 tetap di Alfa.
    await moveMembership(moved, alfa.tenantId, bravo.tenantId);

    const both = await report(
      admin,
      [alfa.tenantId, bravo.tenantId],
      "month=ALL",
    );
    const alfaRef = await tenantRef(alfa);
    const bravoRef = await tenantRef(bravo);

    for (const row of both.breakdown.rows) {
      expect([alfaRef, bravoRef]).toContainEqual(row.tenant);
    }
    const movedRows = both.breakdown.rows.filter(
      (row) => row.personnel.id === moved,
    );
    expect(
      movedRows.map((row) => [row.tenant.id, row.projects_handled]),
    ).toEqual([
      [alfa.tenantId, 1],
      [bravo.tenantId, 0],
    ]);
    // Staff aktif di masing-masing Tenant punya baris di Tenant itu.
    const pairs = both.breakdown.rows.map(
      (row) => `${row.tenant.id}:${row.personnel.id}`,
    );
    for (const side of [alfa, bravo]) {
      for (const person of [side.staff2, side.tenantAdmin]) {
        expect(pairs).toContain(`${side.tenantId}:${person.actor.personnelId}`);
      }
    }
    // Total tetap gabungan.
    expect(both.breakdown.total.projects_handled).toBe(
      both.kpi.projects_handled,
    );
    // Produktivitas dan Rekap_Training tetap satu baris per personnel.
    const seriesIds = both.productivity.series.map((s) => s.personnel_id);
    expect(new Set(seriesIds).size).toBe(seriesIds.length);
    const recapIds = both.cert_recap.rows.map((r) => r.personnel.id);
    expect(new Set(recapIds).size).toBe(recapIds.length);
    expect(both.cert_recap.total.certification).toBe(2);

    // Satu Tenant: semua baris membawa Tenant itu.
    const onlyBravo = await report(admin, [bravo.tenantId], "month=ALL");
    expect(onlyBravo.breakdown.rows.length).toBeGreaterThan(0);
    for (const row of onlyBravo.breakdown.rows) {
      expect(row.tenant).toEqual(bravoRef);
    }
  });
});

describe("review Task 26: active_member dan Tenant Rekap_Training (Req 2.9)", () => {
  it("staff pindah tim A ke B: baris A bukan anggota aktif, baris B anggota aktif, Rekap_Training tenants = [B]", async () => {
    const admin = await createTestActor({ role: "manager", isAdmin: true });
    const { alfa, bravo } = await twoSides();
    const moved = alfa.staff1.actor.personnelId;
    await moveMembership(moved, alfa.tenantId, bravo.tenantId);

    const both = await report(
      admin,
      [alfa.tenantId, bravo.tenantId],
      "month=ALL",
    );
    const flags = both.breakdown.rows
      .filter((row) => row.personnel.id === moved)
      .map((row) => [row.tenant.id, row.personnel.active_member]);
    expect(flags).toEqual([
      [alfa.tenantId, false],
      [bravo.tenantId, true],
    ]);
    // Anggota aktif lain tetap true di Tenant masing-masing.
    const other = both.breakdown.rows.find(
      (row) =>
        row.tenant.id === alfa.tenantId &&
        row.personnel.id === alfa.staff2.actor.personnelId,
    );
    expect(other?.personnel.active_member).toBe(true);

    const recapRow = both.cert_recap.rows.find((r) => r.personnel.id === moved);
    expect(recapRow?.tenants).toEqual([await tenantRef(bravo)]);
    // Satu baris per personnel; baris total tidak membawa tenants.
    expect(
      both.cert_recap.rows.filter((r) => r.personnel.id === moved),
    ).toHaveLength(1);
    expect("tenants" in both.cert_recap.total).toBe(false);
  });
});

describe("Dashboard Saya (Req 10.6, MT-11)", () => {
  it("Admin_Global non-Anggota dengan dua Tenant dipilih mendapat data kosong tanpa by_tenant", async () => {
    const admin = await createTestActor({ role: "manager", isAdmin: true });
    const { alfa, bravo } = await twoSides();

    const own = await report(
      admin,
      [alfa.tenantId, bravo.tenantId],
      `month=ALL&tps=${admin.actor.personnelId}`,
    );

    expect(own.kpi.projects_handled).toBe(0);
    expect(own.kpi.pipeline_count).toBe(0);
    expect(own.breakdown.rows).toEqual([]);
    expect(own.productivity.series).toEqual([]);
    expect(own.cert_recap.rows).toEqual([]);
    expect(own.by_tenant).toBeNull();
  });

  it("staff melihat metrik dirinya dari Tenant tempat ia Anggota aktif", async () => {
    const { bravo } = await twoSides();
    const staff = bravo.staff1;

    const own = await report(
      staff,
      [bravo.tenantId],
      `month=ALL&tps=${staff.actor.personnelId}`,
    );

    expect(own.kpi.projects_handled).toBe(1);
    expect(
      own.breakdown.rows.map((r) => [r.tenant.id, r.personnel.id]),
    ).toEqual([[bravo.tenantId, staff.actor.personnelId]]);
  });
});

describe("setting global (Req 11.1, 11.3)", () => {
  it("settings dan ambang laporan sama di semua Tenant", async () => {
    const admin = await createTestActor({ role: "manager", isAdmin: true });
    const { alfa, bravo } = await twoSides();

    const settingsOf = async (tenantId: string) => {
      const response = await api("GET", "/settings", {
        cookie: admin.cookie,
        headers: headerFor(tenantId),
      });
      expect(response.status).toBe(200);
      return response.json();
    };
    expect(await settingsOf(alfa.tenantId)).toEqual(
      await settingsOf(bravo.tenantId),
    );

    // Project fixture (stage 2026-05-04) melewati `stale_days` yang sama di
    // kedua Tenant.
    for (const side of [alfa, bravo]) {
      const summary = await report(admin, [side.tenantId], "month=ALL");
      expect(summary.attention.stale.map((p) => p.id)).toEqual([
        side.projectId,
      ]);
    }
  });

  it("batas harian AI dihitung per user tanpa memandang Tenant", async () => {
    const { alfa, bravo } = await twoSides();
    const manager = await createTestActor({
      role: "manager",
      memberships: [{ tenantId: alfa.tenantId }, { tenantId: bravo.tenantId }],
    });
    const db = getDb(env);
    const now = Date.parse("2026-06-01T10:00:00Z");
    const setSetting = (key: string, value: unknown) =>
      db
        .insert(schema.appSettings)
        .values({
          key,
          valueJson: JSON.stringify(value),
          updatedAt: now,
          updatedBy: manager.actor.personnelId,
        })
        .onConflictDoUpdate({
          target: schema.appSettings.key,
          set: { valueJson: JSON.stringify(value) },
        });
    await setSetting("ai_model", "vendor/model-tes");
    await setSetting("ai_daily_limit", 2);

    // Dua pesan hari ini, dikirim saat memilih Alfa dan saat memilih Bravo.
    const threadId = crypto.randomUUID();
    await db.insert(schema.chatThreads).values({
      id: threadId,
      personnelId: manager.actor.personnelId,
      title: "t",
      createdAt: now,
      updatedAt: now,
    });
    for (const at of [now - 2000, now - 1000]) {
      await db.insert(schema.chatMessages).values({
        id: crypto.randomUUID(),
        threadId,
        role: "user",
        partsJson: JSON.stringify([{ type: "text", text: `m${at}` }]),
        createdAt: at,
      });
    }

    const refs = [await tenantRef(alfa), await tenantRef(bravo)];
    for (const selected of [[refs[0]], [refs[1]], refs] as TenantRef[][]) {
      const ctx = createServiceCtxForTest(manager.actor, {
        now,
        tenants: {
          access: refs,
          selected: selected.map((t) => t.id),
          memberships: refs.map((t) => ({
            tenantId: t.id,
            isTenantAdmin: false,
          })),
        },
      });
      const { model, callCount } = scriptedModel([textStep("x")]);
      const error = await handleChat({
        ctx,
        env,
        body: {
          thread_id: threadId,
          message: {
            id: crypto.randomUUID(),
            role: "user",
            parts: [{ type: "text", text: "Halo" }],
          },
        },
        waitUntil: () => {},
        deps: { createModel: () => model },
      }).then(
        () => null,
        (e: unknown) => e,
      );
      expect(error).toBeInstanceOf(AppError);
      expect((error as AppError).code).toBe("rate_limited");
      expect(callCount()).toBe(0);
    }
  });
});
