import { env } from "cloudflare:workers";
import { beforeAll, describe, expect, it } from "vitest";
import type { z } from "zod";
import { FIRST_TENANT_ID } from "../../shared/tenant";
import { TurnBudget } from "../../worker/ai/budget";
import { createDbTools } from "../../worker/ai/tools/db";
import { getDb, schema } from "../../worker/db/client";
import type { ServiceCtx } from "../../worker/services/context";
import { listProjects } from "../../worker/services/projects";
import { reportSummary } from "../../worker/services/reports";
import { loadTeam } from "../../worker/services/team";
import { createTestActor } from "../helpers/create-test-actor";
import { buildFixture } from "../helpers/report-fixture";
import {
  firstTenantScope,
  loadOrgScope,
  orgScopeFor,
} from "../helpers/service-ctx";
import { AUTH_WARMUP_TIMEOUT_MS, warmUpAuth } from "../helpers/warm-up-auth";

beforeAll(warmUpAuth, AUTH_WARMUP_TIMEOUT_MS);

// biome-ignore lint/suspicious/noExplicitAny: hasil tool diperiksa secara dinamis
type AnyResult = Record<string, any>;

async function setup() {
  const fixture = await buildFixture();
  const ctx: ServiceCtx = {
    db: getDb(env),
    actor: fixture.staff.actor,
    source: "ai",
    now: Date.now(),
    tenants: firstTenantScope(),
    org: orgScopeFor(fixture.staff.actor),
  };
  const team = await loadTeam(ctx);
  const tools = createDbTools(ctx, team);
  const options = { toolCallId: "call_1", messages: [] } as never;
  const call = async (name: keyof typeof tools, input: unknown) => {
    const tool = tools[name] as {
      execute: (input: unknown, options: never) => Promise<AnyResult>;
    };
    return tool.execute(input, options);
  };
  return { fixture, ctx, tools, call };
}

describe("tool funnel_summary", () => {
  it("sama persis dengan reportSummary untuk bulan dan TPS yang sama", async () => {
    const { fixture, ctx, call } = await setup();
    for (const month of ["2026-05", "2026-04", "all"]) {
      const expected = await reportSummary(ctx, {
        month: month === "all" ? "ALL" : month,
        tps: fixture.staff.actor.personnelId,
      });
      const result = await call("funnel_summary", {
        month,
        tps_email: fixture.staff.actor.email,
      });
      expect(result.ok).toBe(true);
      expect(result.month).toBe(expected.month);
      expect(result.kpi).toEqual(expected.kpi);
      expect(result.kpi_delta).toEqual(expected.kpi_delta);
      expect(result.funnel).toEqual(expected.funnel);
      expect(result.breakdown).toEqual(expected.breakdown);
      expect(Object.keys(result).sort()).toEqual(
        ["breakdown", "funnel", "kpi", "kpi_delta", "month", "ok"].sort(),
      );
    }
  });

  it("email TPS yang tidak dikenal → ok:false not_found", async () => {
    const { call } = await setup();
    const result = await call("funnel_summary", {
      month: "all",
      tps_email: "orang.asing@gmail.com",
    });
    expect(result).toMatchObject({ ok: false, code: "not_found" });
  });
});

describe("tool search_projects", () => {
  it("dengan tps_email hanya mengembalikan project open milik orang itu", async () => {
    const { fixture, call } = await setup();
    const result = await call("search_projects", {
      tps_email: fixture.staff.actor.email.toUpperCase(),
      status: "open",
      limit: 20,
    });
    expect(result.ok).toBe(true);
    expect(result.total).toBe(2);
    const ids = result.projects.map((p: { id: string }) => p.id).sort();
    expect(ids).toEqual([fixture.projectIds.p1, fixture.projectIds.p4].sort());
    expect(result.projects[0]).toHaveProperty("days_since_update");
    expect(result.projects[0]).toHaveProperty("products");
  });

  it("status closed dan all", async () => {
    const { fixture, call } = await setup();
    const closed = await call("search_projects", {
      tps_email: fixture.staff.actor.email,
      status: "closed",
      limit: 20,
    });
    expect(closed.total).toBe(2);
    const all = await call("search_projects", {
      tps_email: fixture.staff.actor.email,
      status: "all",
      limit: 20,
    });
    expect(all.total).toBe(4);
  });

  it("limit 21 ditolak oleh schema input", async () => {
    const { tools } = await setup();
    const schema = tools.search_projects.inputSchema as unknown as z.ZodType;
    expect(schema.safeParse({ limit: 21 }).success).toBe(false);
    expect(schema.safeParse({ limit: 20 }).success).toBe(true);
    expect(schema.safeParse({}).success).toBe(true);
  });

  it("status needs_update sama dengan filter Funnel 'Perlu diupdate' dan membawa is_stale", async () => {
    const { ctx, tools, call } = await setup();
    const schema = tools.search_projects.inputSchema as unknown as z.ZodType;
    expect(schema.safeParse({ status: "needs_update" }).success).toBe(true);

    const expected = await listProjects(ctx, {
      status: "needs_update",
      sort: "stale_desc",
      page: 1,
      page_size: 20,
    });
    expect(expected.total).toBeGreaterThan(0);
    const result = await call("search_projects", {
      status: "needs_update",
      limit: 20,
    });
    expect(result.ok).toBe(true);
    expect(result.total).toBe(expected.total);
    expect(result.projects.map((p: { id: string }) => p.id)).toEqual(
      expected.items.map((p) => p.id),
    );
    for (const project of result.projects) {
      expect(project.is_stale).toBe(true);
    }
  });

  it("produk yang tidak dikenal → not_found", async () => {
    const { call } = await setup();
    const result = await call("search_projects", {
      product: "Produk Tidak Ada",
      status: "open",
      limit: 5,
    });
    expect(result).toMatchObject({ ok: false, code: "not_found" });
  });
});

describe("tool get_project", () => {
  it("mengembalikan ringkasan dan stage, tanpa aktivitas", async () => {
    const { fixture, call } = await setup();
    const result = await call("get_project", {
      project_id: fixture.projectIds.p3,
    });
    expect(result.ok).toBe(true);
    expect(result.project.id).toBe(fixture.projectIds.p3);
    expect(result.project.current_stage).toBe("close_lost");
    expect(result.project.stages).toEqual([
      { stage: "close_lost", date: "2026-06-01" },
    ]);
    expect(result).not.toHaveProperty("activities");
  });

  it("project tidak ada → ok:false not_found", async () => {
    const { call } = await setup();
    const result = await call("get_project", { project_id: "tidak-ada" });
    expect(result).toMatchObject({ ok: false, code: "not_found" });
  });
});

describe("tool cert_summary", () => {
  it("rekap sama dengan reportSummary; expiring dibatasi rentang hari", async () => {
    const { fixture, ctx, call } = await setup();
    const expected = await reportSummary(ctx, {
      month: "ALL",
      tps: fixture.staff.actor.personnelId,
    });
    const within90 = await call("cert_summary", {
      month: "all",
      tps_email: fixture.staff.actor.email,
      expiring_within_days: 90,
    });
    expect(within90.ok).toBe(true);
    expect(within90.cert_recap).toEqual(expected.cert_recap);
    expect(within90.expiring.map((c: { name: string }) => c.name)).toEqual([
      "C7",
    ]);

    const within365 = await call("cert_summary", {
      month: "all",
      tps_email: fixture.staff.actor.email,
      expiring_within_days: 365,
    });
    expect(within365.expiring.map((c: { name: string }) => c.name)).toEqual([
      "C7",
      "C8",
    ]);
  });
});

describe("tool recent_changes", () => {
  const options = { toolCallId: "call_1", messages: [] } as never;

  /** Tools dengan `now` tetap, supaya rentang tanggal tidak tercampur data test lain. */
  async function setupAt(nowIso: string, budget?: TurnBudget) {
    const a = await createTestActor({ role: "manager" });
    const b = await createTestActor({
      role: "staff",
      supervisorId: a.actor.personnelId,
    });
    const ctx: ServiceCtx = {
      db: getDb(env),
      actor: a.actor,
      source: "ai",
      now: Date.parse(nowIso),
      tenants: firstTenantScope(),
      org: await loadOrgScope(a.actor),
    };
    const team = await loadTeam(ctx);
    const tools = createDbTools(ctx, team, { budget });
    const call = (input: unknown) =>
      (
        tools.recent_changes as unknown as {
          execute: (input: unknown, options: never) => Promise<AnyResult>;
        }
      ).execute(input, options);
    let seq = 0;
    const audit = (
      actorId: string,
      entity: string,
      action: "create" | "update" | "delete",
      atIso: string,
      source: "manual" | "ai" = "manual",
    ) => {
      seq += 1;
      return ctx.db.insert(schema.auditLog).values({
        id: `rc-${crypto.randomUUID()}-${seq}`,
        actorPersonnelId: actorId,
        source,
        entity,
        entityId: `e-${seq}`,
        action,
        changesJson: "{}",
        at: Date.parse(atIso),
        // Sama dengan penulisan nyata dan backfill migrasi 0018: entitas
        // Data_Per_Tenant ber-Tenant TPS 1, entitas lain tanpa Tenant.
        tenantId: ["project", "project_stage", "activity", "product"].includes(
          entity,
        )
          ? FIRST_TENANT_ID
          : null,
      });
    };
    return { a, b, ctx, call, audit };
  }

  it("menghitung perubahan per orang di hari Jakarta, sisanya masuk no_changes", async () => {
    const { a, b, call, audit } = await setupAt("2020-03-10T15:00:00+07:00");
    const A = a.actor.personnelId;
    await audit(A, "project", "create", "2020-03-10T00:00:00+07:00");
    await audit(A, "project_stage", "create", "2020-03-10T09:00:00+07:00");
    await audit(
      A,
      "project_stage",
      "create",
      "2020-03-10T09:30:00+07:00",
      "ai",
    );
    await audit(A, "activity", "update", "2020-03-10T10:15:00+07:00");
    await audit(A, "certification", "delete", "2020-03-10T11:00:00+07:00");
    // Di luar hari itu (batas tepat 00:00 hari berikutnya dan hari sebelumnya).
    await audit(A, "project", "update", "2020-03-11T00:00:00+07:00");
    await audit(A, "project", "update", "2020-03-09T23:59:59+07:00");
    // Entitas di luar data kerja tidak dihitung.
    await audit(A, "suggestion", "create", "2020-03-10T12:00:00+07:00");
    await audit(A, "personnel", "update", "2020-03-10T12:00:00+07:00");
    await audit(A, "app_settings", "update", "2020-03-10T12:00:00+07:00");

    const result = await call({});
    expect(result.ok).toBe(true);
    expect(result.from).toBe("2020-03-10");
    expect(result.to).toBe("2020-03-10");
    const mine = result.people.find(
      (p: { email: string }) => p.email === a.actor.email,
    );
    expect(mine).toEqual({
      tps: a.actor.shortName,
      email: a.actor.email,
      total: 5,
      via_ai: 1,
      last_change_at: "2020-03-10 11:00",
      by_entity: {
        project: { create: 1, update: 0, delete: 0 },
        project_stage: { create: 2, update: 0, delete: 0 },
        activity: { create: 0, update: 1, delete: 0 },
        certification: { create: 0, update: 0, delete: 1 },
      },
    });
    expect(result.no_changes).toContain(b.actor.shortName);
    expect(result.no_changes).not.toContain(a.actor.shortName);
  });

  it("rentang from..to inklusif dan tps_email membatasi ke satu orang tanpa no_changes", async () => {
    const { a, b, call, audit } = await setupAt("2020-04-20T08:00:00+07:00");
    await audit(
      a.actor.personnelId,
      "activity",
      "create",
      "2020-04-01T08:00:00+07:00",
    );
    await audit(
      a.actor.personnelId,
      "activity",
      "create",
      "2020-04-03T23:00:00+07:00",
    );
    await audit(
      b.actor.personnelId,
      "activity",
      "create",
      "2020-04-02T08:00:00+07:00",
    );

    const result = await call({
      from: "2020-04-01",
      to: "2020-04-03",
      tps_email: a.actor.email.toUpperCase(),
    });
    expect(result.ok).toBe(true);
    expect(result.people).toHaveLength(1);
    expect(result.people[0]).toMatchObject({
      email: a.actor.email,
      total: 2,
      last_change_at: "2020-04-03 23:00",
    });
    expect(result).not.toHaveProperty("no_changes");
  });

  it("input tidak valid → ok:false", async () => {
    const { call } = await setupAt("2020-05-15T08:00:00+07:00");
    expect(await call({ tps_email: "orang.asing@gmail.com" })).toMatchObject({
      ok: false,
      code: "not_found",
    });
    expect(await call({ from: "2020-05-10", to: "2020-05-09" })).toMatchObject({
      ok: false,
      code: "validation",
    });
    expect(await call({ from: "2020-05-16" })).toMatchObject({
      ok: false,
      code: "validation",
    });
    expect(await call({ from: "2020-04-01", to: "2020-05-02" })).toMatchObject({
      ok: false,
      code: "validation",
    });
    // 31 hari inklusif masih boleh.
    expect((await call({ from: "2020-04-01", to: "2020-05-01" })).ok).toBe(
      true,
    );
  });

  it("memakai 1 query dari anggaran giliran", async () => {
    const { call } = await setupAt(
      "2020-06-01T08:00:00+07:00",
      new TurnBudget({ dbQueries: 1 }),
    );
    expect((await call({})).ok).toBe(true);
    expect(await call({})).toMatchObject({
      ok: false,
      code: "budget_exhausted",
    });
  });

  it("mencatat input lewat API pada hari ini untuk TPS itu", async () => {
    const { fixture, call } = await setup();
    const result = await call("recent_changes", {
      tps_email: fixture.staff.actor.email,
    });
    expect(result.ok).toBe(true);
    expect(result.people).toHaveLength(1);
    const byEntity = result.people[0].by_entity;
    expect(byEntity.project.create).toBeGreaterThan(0);
    expect(byEntity.project_stage.create).toBeGreaterThan(0);
    expect(byEntity.activity.create).toBeGreaterThan(0);
    expect(byEntity.certification.create).toBeGreaterThan(0);
  });
});
