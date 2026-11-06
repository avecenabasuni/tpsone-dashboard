import { env } from "cloudflare:workers";
import { beforeAll, describe, expect, it } from "vitest";
import type { z } from "zod";
import { createDbTools } from "../../worker/ai/tools/db";
import { getDb } from "../../worker/db/client";
import type { ServiceCtx } from "../../worker/services/context";
import { listProjects } from "../../worker/services/projects";
import { reportSummary } from "../../worker/services/reports";
import { loadTeam } from "../../worker/services/team";
import { buildFixture } from "../helpers/report-fixture";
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
