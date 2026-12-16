// Tools Google untuk AI dan rantai chat dengan bukti (Task 11.2, 11.5).
import { env } from "cloudflare:workers";
import { and, eq } from "drizzle-orm";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import type { z } from "zod";
import {
  DB_BUDGET_EXHAUSTED_MESSAGE,
  TurnBudget,
} from "../../worker/ai/budget";
import { handleChat } from "../../worker/ai/chat";
import {
  createGoogleTools,
  UNTRUSTED_NOTE,
} from "../../worker/ai/tools/google";
import { getDb, schema } from "../../worker/db/client";
import type { ServiceCtx } from "../../worker/services/context";
import { loadTeam } from "../../worker/services/team";
import events from "../fixtures/google/events.json";
import full from "../fixtures/google/message-full-multipart.json";
import metadata from "../fixtures/google/message-metadata.json";
import list from "../fixtures/google/messages-list.json";
import { createTestActor, type TestActor } from "../helpers/create-test-actor";
import { readRefreshToken, seedGoogleAccount } from "../helpers/google-account";
import { scriptedModel, textStep, toolCallStep } from "../helpers/mock-model";
import {
  firstTenantScope,
  loadOrgScope,
  orgScopeFor,
} from "../helpers/service-ctx";
import { AUTH_WARMUP_TIMEOUT_MS, warmUpAuth } from "../helpers/warm-up-auth";

beforeAll(warmUpAuth, AUTH_WARMUP_TIMEOUT_MS);
afterEach(() => vi.restoreAllMocks());

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

function urlOf(input: RequestInfo | URL): URL {
  return new URL(input instanceof Request ? input.url : String(input));
}

type MockOptions = { gmailStatus?: number; calendarStatus?: number };

/** Mock fetch Gmail (list, metadata, full) dan Calendar. */
function mockGoogle(options: MockOptions = {}) {
  return vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
    const url = urlOf(input);
    if (url.host === "gmail.googleapis.com") {
      if (options.gmailStatus) return json({}, options.gmailStatus);
      if (url.pathname.endsWith("/messages")) return json(list);
      const id = url.pathname.split("/").pop();
      if (url.searchParams.get("format") === "full") {
        return json({ ...full, id, threadId: `t-${id}` });
      }
      return json({ ...metadata, id, threadId: `t-${id}` });
    }
    if (url.host === "www.googleapis.com") {
      if (options.calendarStatus) return json({}, options.calendarStatus);
      return json(events);
    }
    throw new Error(`fetch tak terduga: ${url.host}`);
  });
}

function makeCtx(t: TestActor, org = orgScopeFor(t.actor)): ServiceCtx {
  return {
    db: getDb(env),
    actor: t.actor,
    source: "ai",
    now: Date.now(),
    tenants: firstTenantScope(),
    org,
  };
}

const execOptions = { toolCallId: "test", messages: [] } as never;

/** Baris log akses Google (`audit_log` entity `google_access`) milik personnel ini. */
function googleAccessRows(personnelId: string) {
  return getDb(env)
    .select()
    .from(schema.auditLog)
    .where(
      and(
        eq(schema.auditLog.entity, "google_access"),
        eq(schema.auditLog.entityId, personnelId),
      ),
    );
}

/** Header authorization tiap panggilan fetch (lihat `worker/google/http.ts`). */
function authHeaders(spy: { mock: { calls: unknown[][] } }): string[] {
  return spy.mock.calls.map((call) => {
    const headers = (call[1] as RequestInit | undefined)?.headers as
      | Record<string, string>
      | undefined;
    return headers?.authorization ?? "";
  });
}

async function setup(role: "staff" | "manager" = "manager") {
  const actor = await createTestActor({ role });
  const virgo = await createTestActor({
    role: "staff",
    fullName: "Sandika Virgo",
    shortName: "Virgo",
    // Hanya atasan langsung (manager) yang boleh membaca mailbox/kalender Virgo.
    supervisorId: role === "manager" ? actor.actor.personnelId : undefined,
  });
  const ctx = makeCtx(actor, await loadOrgScope(actor.actor));
  const team = await loadTeam(ctx);
  const budget = new TurnBudget();
  const tools = createGoogleTools({ ctx, env, team, budget });
  return { actor, virgo, ctx, team, budget, tools };
}

type Failure = { ok: false; code: string; message: string };
type EmailsOk = {
  ok: true;
  untrusted_content: {
    note: string;
    emails: { gmail_id: string; link: string | null; from: string }[];
  };
};

describe("search_email", () => {
  it("manager membaca mailbox Virgo memakai token Virgo, tercatat di audit", async () => {
    const { actor, virgo, tools, budget } = await setup("manager");
    await seedGoogleAccount(actor.actor.userId);
    await seedGoogleAccount(virgo.actor.userId, { accessToken: "ya29.virgo" });
    const spy = mockGoogle();

    const result = (await tools.search_email.execute?.(
      {
        query: "POC",
        person_email: virgo.actor.email,
        newer_than_days: 90,
        max: 8,
      },
      execOptions,
    )) as EmailsOk & { mailbox_owner: string };

    expect(result.ok).toBe(true);
    expect(result.mailbox_owner).toBe("Sandika Virgo");
    expect(result.untrusted_content.note).toBe(UNTRUSTED_NOTE);
    expect(result.untrusted_content.emails).toHaveLength(5);
    expect(result.untrusted_content.emails[0]?.link).toBe(
      `https://mail.google.com/mail/?authuser=${encodeURIComponent(actor.actor.email)}#search/rfc822msgid%3ACAF%3Dabc%2B1%40mail.gmail.com`,
    );
    const listCall = spy.mock.calls
      .map(([input]) => urlOf(input))
      .find((url) => url.pathname.endsWith("/messages"));
    expect(listCall?.searchParams.get("q")).toBe("POC newer_than:90d");
    // 1 token + 1 list + 8 metadata dipesan, fetch nyata 1 list + 5 metadata.
    expect(spy).toHaveBeenCalledTimes(6);
    expect(authHeaders(spy).every((h) => h === "Bearer ya29.virgo")).toBe(true);
    expect(budget.googleUsed).toBe(10);

    const rows = await googleAccessRows(virgo.actor.personnelId);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      action: "read",
      source: "ai",
      actorPersonnelId: actor.actor.personnelId,
      tenantId: null,
    });
    expect(JSON.parse(rows[0]?.changesJson ?? "null")).toEqual({
      tool: "search_email",
      target_email: virgo.actor.email.toLowerCase(),
      query: "POC",
      newer_than_days: 90,
    });
  });

  it("manager menargetkan Virgo yang belum connect → member_google_not_connected tanpa fetch dan tanpa audit", async () => {
    const { actor, virgo, tools } = await setup("manager");
    await seedGoogleAccount(actor.actor.userId);
    const spy = mockGoogle();

    const result = (await tools.search_email.execute?.(
      {
        query: "POC",
        person_email: virgo.actor.email,
        newer_than_days: 90,
        max: 8,
      },
      execOptions,
    )) as Failure;

    expect(result.code).toBe("member_google_not_connected");
    expect(result.message).toContain("Sandika Virgo");
    expect(spy).not.toHaveBeenCalled();
    expect(await googleAccessRows(virgo.actor.personnelId)).toHaveLength(0);
  });

  it("Gmail 401 untuk token Virgo → member_google_reconnect_required, token Virgo dihapus, token manager tetap", async () => {
    const { actor, virgo, tools } = await setup("manager");
    await seedGoogleAccount(actor.actor.userId);
    await seedGoogleAccount(virgo.actor.userId, { accessToken: "ya29.virgo" });
    mockGoogle({ gmailStatus: 401 });

    const result = (await tools.search_email.execute?.(
      {
        query: "POC",
        person_email: virgo.actor.email,
        newer_than_days: 90,
        max: 8,
      },
      execOptions,
    )) as Failure;

    expect(result.code).toBe("member_google_reconnect_required");
    expect(await readRefreshToken(virgo.actor.userId)).toBeNull();
    expect(await readRefreshToken(actor.actor.userId)).not.toBeNull();
  });

  it("staff menargetkan email personnel lain → forbidden tanpa fetch dan tanpa anggaran", async () => {
    const { actor, virgo, tools, budget } = await setup("staff");
    await seedGoogleAccount(actor.actor.userId);
    const spy = mockGoogle();

    const result = (await tools.search_email.execute?.(
      {
        query: "POC",
        person_email: virgo.actor.email,
        newer_than_days: 90,
        max: 8,
      },
      execOptions,
    )) as Failure;

    expect(result).toMatchObject({ ok: false, code: "forbidden" });
    expect(spy).not.toHaveBeenCalled();
    expect(budget.googleUsed).toBe(0);
  });

  it("manager menargetkan manager lain → forbidden tanpa fetch, tanpa anggaran, tanpa log akses", async () => {
    const actor = await createTestActor({ role: "manager" });
    const boss = await createTestActor({
      role: "manager",
      fullName: "Boss Lain",
      shortName: "Boss",
    });
    const ctx = makeCtx(actor);
    const team = await loadTeam(ctx);
    const budget = new TurnBudget();
    const tools = createGoogleTools({ ctx, env, team, budget });
    await seedGoogleAccount(actor.actor.userId);
    await seedGoogleAccount(boss.actor.userId);
    const spy = mockGoogle();

    const result = await tools.search_email.execute?.(
      {
        query: "POC",
        person_email: boss.actor.email,
        newer_than_days: 90,
        max: 8,
      },
      execOptions,
    );

    expect(result).toEqual({
      ok: false,
      code: "forbidden",
      message: `Email ${boss.actor.email} bukan anggota aktif tim yang dipilih.`,
    });
    expect(spy).not.toHaveBeenCalled();
    expect(budget.googleUsed).toBe(0);
    expect(budget.dbUsed).toBe(0);
    expect(await googleAccessRows(boss.actor.personnelId)).toHaveLength(0);
  });

  it("manager dengan email asing → ditolak tanpa fetch", async () => {
    const { actor, tools } = await setup("manager");
    await seedGoogleAccount(actor.actor.userId);
    const spy = mockGoogle();

    const result = (await tools.search_email.execute?.(
      {
        query: "POC",
        person_email: "orang@luar.com",
        newer_than_days: 90,
        max: 8,
      },
      execOptions,
    )) as Failure;

    expect(result.ok).toBe(false);
    expect(result.message).toContain("bukan anggota aktif tim yang dipilih");
    expect(spy).not.toHaveBeenCalled();
  });

  it("belum terhubung → google_not_connected tanpa fetch", async () => {
    const { tools } = await setup("manager");
    const spy = mockGoogle();

    const result = (await tools.search_email.execute?.(
      { query: "POC", newer_than_days: 90, max: 8 },
      execOptions,
    )) as Failure;

    expect(result).toMatchObject({ ok: false, code: "google_not_connected" });
    expect(spy).not.toHaveBeenCalled();
  });

  it("Gmail 401 → google_reconnect_required, refresh token di DB dihapus, panggilan berikutnya tanpa fetch", async () => {
    const { actor, tools } = await setup("manager");
    await seedGoogleAccount(actor.actor.userId);
    const spy = mockGoogle({ gmailStatus: 401 });

    const first = (await tools.search_email.execute?.(
      { query: "POC", newer_than_days: 90, max: 8 },
      execOptions,
    )) as Failure;
    expect(first).toMatchObject({
      ok: false,
      code: "google_reconnect_required",
    });
    expect(await readRefreshToken(actor.actor.userId)).toBeNull();

    const callsAfterFirst = spy.mock.calls.length;
    const second = (await tools.list_events.execute?.(
      { from: "2026-06-01", to: "2026-06-30" },
      execOptions,
    )) as Failure;
    expect(second.code).toBe("google_reconnect_required");
    expect(spy.mock.calls.length).toBe(callsAfterFirst);
  });
});

describe("read_email dan anggaran", () => {
  it("read_email keempat dalam satu giliran → budget_exhausted", async () => {
    const { actor, tools } = await setup("manager");
    await seedGoogleAccount(actor.actor.userId);
    mockGoogle();

    for (let i = 0; i < 3; i += 1) {
      const ok = (await tools.read_email.execute?.(
        { gmail_id: `m${i}` },
        execOptions,
      )) as {
        ok: true;
        untrusted_content: { note: string; email: { body: string } };
      };
      expect(ok.ok).toBe(true);
      expect(ok.untrusted_content.note).toBe(UNTRUSTED_NOTE);
      expect(ok.untrusted_content.email.body.length).toBeGreaterThan(0);
    }
    const fourth = (await tools.read_email.execute?.(
      { gmail_id: "m4" },
      execOptions,
    )) as Failure;
    expect(fourth.code).toBe("budget_exhausted");
  });

  it("read_email dengan person_email Virgo memakai token Virgo dan tercatat di audit", async () => {
    const { actor, virgo, tools } = await setup("manager");
    await seedGoogleAccount(actor.actor.userId);
    await seedGoogleAccount(virgo.actor.userId, { accessToken: "ya29.virgo" });
    const spy = mockGoogle();

    const result = (await tools.read_email.execute?.(
      { gmail_id: "m1", person_email: virgo.actor.email },
      execOptions,
    )) as { ok: boolean };

    expect(result.ok).toBe(true);
    expect(authHeaders(spy)).toEqual(["Bearer ya29.virgo"]);
    const rows = await googleAccessRows(virgo.actor.personnelId);
    expect(rows).toHaveLength(1);
    expect(JSON.parse(rows[0]?.changesJson ?? "null")).toEqual({
      tool: "read_email",
      target_email: virgo.actor.email.toLowerCase(),
      gmail_id: "m1",
    });
  });

  it("search_email ditolak jika sisa anggaran kurang dari 2 panggilan data", async () => {
    const actor = await createTestActor({ role: "manager" });
    await seedGoogleAccount(actor.actor.userId);
    const spy = mockGoogle();
    const ctx = makeCtx(actor);
    const budget = new TurnBudget({ googleCalls: 2, readEmail: 3 });
    const tools = createGoogleTools({
      ctx,
      env,
      team: await loadTeam(ctx),
      budget,
    });

    // 2 panggilan: 1 token + 1 list, tidak cukup untuk metadata.
    const result = (await tools.search_email.execute?.(
      { query: "POC", newer_than_days: 90, max: 8 },
      execOptions,
    )) as Failure;
    expect(result.code).toBe("budget_exhausted");
    expect(spy).not.toHaveBeenCalled();
  });
});

describe("list_events", () => {
  it("manager membaca kalender Virgo: primary dengan token Virgo, tercatat di audit", async () => {
    const { actor, virgo, tools } = await setup("manager");
    await seedGoogleAccount(actor.actor.userId);
    await seedGoogleAccount(virgo.actor.userId, { accessToken: "ya29.virgo" });
    const spy = mockGoogle();

    const result = (await tools.list_events.execute?.(
      { person_email: virgo.actor.email, from: "2026-06-01", to: "2026-06-30" },
      execOptions,
    )) as { ok: boolean; calendar: string };

    expect(result.ok).toBe(true);
    expect(result.calendar).toBe("Sandika Virgo");
    const url = urlOf(spy.mock.calls[0]?.[0] as RequestInfo);
    expect(url.pathname).toBe("/calendar/v3/calendars/primary/events");
    expect(authHeaders(spy)).toEqual(["Bearer ya29.virgo"]);
    const rows = await googleAccessRows(virgo.actor.personnelId);
    expect(rows).toHaveLength(1);
    expect(JSON.parse(rows[0]?.changesJson ?? "null")).toEqual({
      tool: "list_events",
      target_email: virgo.actor.email.toLowerCase(),
      from: "2026-06-01",
      to: "2026-06-30",
    });
  });

  it("tanggal kalender yang tidak ada ditolak schema input", async () => {
    const { tools } = await setup("manager");
    const schema = tools.list_events.inputSchema as unknown as z.ZodType;
    expect(
      schema.safeParse({ from: "2026-02-30", to: "2026-03-05" }).success,
    ).toBe(false);
    expect(
      schema.safeParse({ from: "2026-06-01", to: "2026-13-01" }).success,
    ).toBe(false);
    expect(
      schema.safeParse({ from: "2028-02-29", to: "2028-03-05" }).success,
    ).toBe(true);
  });

  it("rentang lebih dari 62 hari → validation tanpa fetch", async () => {
    const { actor, tools } = await setup("manager");
    await seedGoogleAccount(actor.actor.userId);
    const spy = mockGoogle();

    const result = (await tools.list_events.execute?.(
      { from: "2026-01-01", to: "2026-06-30" },
      execOptions,
    )) as Failure;
    expect(result.code).toBe("validation");
    expect(spy).not.toHaveBeenCalled();
  });

  it("staff membaca kalender sendiri: primary, rentang Jakarta, link authuser", async () => {
    const { actor, tools } = await setup("staff");
    await seedGoogleAccount(actor.actor.userId);
    const spy = mockGoogle();

    const result = (await tools.list_events.execute?.(
      { from: "2026-06-01", to: "2026-06-30" },
      execOptions,
    )) as {
      ok: true;
      untrusted_content: { events: { link: string; attendees: string[] }[] };
    };

    expect(result.ok).toBe(true);
    const url = urlOf(spy.mock.calls[0]?.[0] as RequestInfo);
    expect(url.pathname).toBe("/calendar/v3/calendars/primary/events");
    expect(url.searchParams.get("timeMin")).toBe("2026-06-01T00:00:00+07:00");
    expect(url.searchParams.get("timeMax")).toBe("2026-07-01T00:00:00+07:00");
    expect(result.untrusted_content.events[0]?.link).toBe(
      `https://www.google.com/calendar/event?eid=YWJjMTIz&authuser=${encodeURIComponent(actor.actor.email)}`,
    );
    expect(result.untrusted_content.events[0]?.attendees).toEqual([
      "rizki.ardiansyah@berca.co.id",
    ]);
    expect(await googleAccessRows(actor.actor.personnelId)).toHaveLength(0);
  });

  it("akses kalender anggota memakai anggaran D1: token pertama 3 + log 1, panggilan kedua hanya log", async () => {
    const { actor, virgo, tools, budget } = await setup("manager");
    await seedGoogleAccount(actor.actor.userId);
    await seedGoogleAccount(virgo.actor.userId);
    mockGoogle();
    const input = {
      person_email: virgo.actor.email,
      from: "2026-06-01",
      to: "2026-06-30",
    };

    await tools.list_events.execute?.(input, execOptions);
    expect(budget.dbUsed).toBe(4);
    await tools.list_events.execute?.(input, execOptions);
    expect(budget.dbUsed).toBe(5);
  });

  it("kalender sendiri tidak memakai anggaran D1", async () => {
    const { actor, tools, budget } = await setup("staff");
    await seedGoogleAccount(actor.actor.userId);
    mockGoogle();

    const result = (await tools.list_events.execute?.(
      { from: "2026-06-01", to: "2026-06-30" },
      execOptions,
    )) as { ok: boolean };
    expect(result.ok).toBe(true);
    expect(budget.dbUsed).toBe(0);
  });

  it("anggaran D1 habis → budget_exhausted tanpa fetch dan tanpa log akses", async () => {
    const { actor, virgo, ctx, team } = await setup("manager");
    await seedGoogleAccount(actor.actor.userId);
    await seedGoogleAccount(virgo.actor.userId);
    const spy = mockGoogle();
    const tools = createGoogleTools({
      ctx,
      env,
      team,
      budget: new TurnBudget({ dbQueries: 3 }),
    });

    const result = await tools.list_events.execute?.(
      { person_email: virgo.actor.email, from: "2026-06-01", to: "2026-06-30" },
      execOptions,
    );
    expect(result).toEqual({
      ok: false,
      code: "budget_exhausted",
      message: DB_BUDGET_EXHAUSTED_MESSAGE,
    });
    expect(spy).not.toHaveBeenCalled();
    expect(await googleAccessRows(virgo.actor.personnelId)).toHaveLength(0);
  });
});

describe("rantai chat dengan bukti (Task 11.5)", () => {
  it("search_projects → search_email → list_events → jawaban, stream membawa link bukti", async () => {
    const manager = await createTestActor({ role: "manager" });
    const virgo = await createTestActor({
      role: "staff",
      fullName: "Sandika Virgo",
      shortName: "Virgo",
      supervisorId: manager.actor.personnelId,
    });
    await seedGoogleAccount(manager.actor.userId);
    await seedGoogleAccount(virgo.actor.userId);
    await getDb(env)
      .insert(schema.appSettings)
      .values({
        key: "ai_model",
        valueJson: JSON.stringify("test/model"),
        updatedAt: Date.now(),
        updatedBy: manager.actor.personnelId,
      })
      .onConflictDoUpdate({
        target: schema.appSettings.key,
        set: { valueJson: JSON.stringify("test/model") },
      });
    const spy = mockGoogle();

    const { model, callCount } = scriptedModel([
      toolCallStep("search_projects", {
        tps_email: virgo.actor.email,
        status: "open",
        limit: 10,
      }),
      toolCallStep("search_email", {
        query: "POC",
        person_email: virgo.actor.email,
        newer_than_days: 90,
        max: 8,
      }),
      toolCallStep("list_events", {
        person_email: virgo.actor.email,
        from: "2026-06-01",
        to: "2026-06-30",
      }),
      textStep("Virgo sedang POC Veeam di Indexim."),
    ]);

    const pending: Promise<unknown>[] = [];
    const response = await handleChat({
      ctx: {
        ...makeCtx(manager, await loadOrgScope(manager.actor)),
        source: "manual",
      },
      env,
      body: {
        thread_id: crypto.randomUUID(),
        message: {
          id: crypto.randomUUID(),
          role: "user",
          parts: [{ type: "text", text: "Virgo sedang POC atau nggak?" }],
        },
      },
      waitUntil: (p) => {
        pending.push(p);
      },
      deps: { createModel: () => model },
    });
    const text = await response.text();
    await Promise.all(pending);

    expect(callCount()).toBe(4);
    expect(text).toContain("untrusted_content");
    expect(text).toContain("https://mail.google.com/mail/?authuser=");
    expect(text).toContain("rfc822msgid%3ACAF%3Dabc%2B1%40mail.gmail.com");
    expect(text).toContain("eid=YWJjMTIz&authuser=");
    expect(text).toContain("Virgo sedang POC Veeam di Indexim.");
    // Gmail: 1 list + 5 metadata. Calendar: 1. Total di bawah anggaran 24.
    expect(spy).toHaveBeenCalledTimes(7);
    expect(spy.mock.calls.length).toBeLessThanOrEqual(24);
  });
});
