import { env } from "cloudflare:workers";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { createChatModel } from "../../worker/ai/openrouter";
import { getDb, schema } from "../../worker/db/client";
import { api, type ErrorBody, readJson } from "../helpers/api";
import { createTestActor, type TestActor } from "../helpers/create-test-actor";
import { AUTH_WARMUP_TIMEOUT_MS, warmUpAuth } from "../helpers/warm-up-auth";

beforeAll(warmUpAuth, AUTH_WARMUP_TIMEOUT_MS);
afterEach(() => vi.restoreAllMocks());

async function seedThread(owner: TestActor, title: string): Promise<string> {
  const id = crypto.randomUUID();
  const now = Date.now();
  const db = getDb(env);
  await db.insert(schema.chatThreads).values({
    id,
    personnelId: owner.actor.personnelId,
    title,
    createdAt: now,
    updatedAt: now,
  });
  await db.insert(schema.chatMessages).values({
    id: crypto.randomUUID(),
    threadId: id,
    role: "user",
    partsJson: JSON.stringify([{ type: "text", text: title }]),
    createdAt: now,
  });
  return id;
}

describe("route thread chat", () => {
  it("GET /chat/threads hanya mengembalikan thread sendiri", async () => {
    const me = await createTestActor({ role: "manager" });
    const other = await createTestActor({ role: "staff" });
    const mine = await seedThread(me, "milik saya");
    await seedThread(other, "milik orang lain");

    const res = await api("GET", "/chat/threads", { cookie: me.cookie });
    expect(res.status).toBe(200);
    const items = await readJson<{ id: string }[]>(res);
    expect(items.map((t) => t.id)).toEqual([mine]);
  });

  it("GET thread orang lain → 403, thread sendiri berisi pesan", async () => {
    const me = await createTestActor({ role: "staff" });
    const admin = await createTestActor({ role: "manager", isAdmin: true });
    const mine = await seedThread(me, "halo");

    const own = await api("GET", `/chat/threads/${mine}`, {
      cookie: me.cookie,
    });
    expect(own.status).toBe(200);
    const detail = await readJson<{ messages: unknown[] }>(own);
    expect(detail.messages).toHaveLength(1);

    const denied = await api("GET", `/chat/threads/${mine}`, {
      cookie: admin.cookie,
    });
    expect(denied.status).toBe(403);
  });

  it("DELETE thread orang lain → 403; milik sendiri terhapus beserta pesannya", async () => {
    const me = await createTestActor({ role: "staff" });
    const other = await createTestActor({ role: "staff" });
    const theirs = await seedThread(other, "rahasia");
    const mine = await seedThread(me, "hapus saya");

    const denied = await api("DELETE", `/chat/threads/${theirs}`, {
      cookie: me.cookie,
    });
    expect(denied.status).toBe(403);

    const ok = await api("DELETE", `/chat/threads/${mine}`, {
      cookie: me.cookie,
    });
    expect(ok.status).toBe(200);
    const after = await api("GET", `/chat/threads/${mine}`, {
      cookie: me.cookie,
    });
    expect(after.status).toBe(404);
  });

  it("POST /chat tanpa model dipilih → 409 conflict", async () => {
    const me = await createTestActor({ role: "staff" });
    const res = await api("POST", "/chat", {
      cookie: me.cookie,
      body: {
        thread_id: crypto.randomUUID(),
        message: {
          id: "m1",
          role: "user",
          parts: [{ type: "text", text: "Halo" }],
        },
      },
    });
    expect(res.status).toBe(409);
    expect((await readJson<ErrorBody>(res)).error.message).toContain(
      "Model AI belum dipilih",
    );
  });

  it("POST /chat dengan pesan lebih dari 4.000 karakter → 400", async () => {
    const me = await createTestActor({ role: "staff" });
    const res = await api("POST", "/chat", {
      cookie: me.cookie,
      body: {
        thread_id: crypto.randomUUID(),
        message: {
          id: "m1",
          role: "user",
          parts: [{ type: "text", text: "a".repeat(4001) }],
        },
      },
    });
    expect(res.status).toBe(400);
  });
});

describe("settings AI", () => {
  it("staff PATCH ai_model → 403", async () => {
    const staff = await createTestActor({ role: "staff" });
    const res = await api("PATCH", "/settings", {
      cookie: staff.cookie,
      body: { ai_model: "vendor/model" },
    });
    expect(res.status).toBe(403);
  });

  it("admin PATCH lalu GET membaca pengaturan AI; staff tidak melihat bagian AI", async () => {
    const admin = await createTestActor({ role: "staff", isAdmin: true });
    const staff = await createTestActor({ role: "staff" });
    const patch = await api("PATCH", "/settings", {
      cookie: admin.cookie,
      body: { ai_model: "vendor/model", ai_daily_limit: 25, ai_zdr_only: true },
    });
    expect(patch.status).toBe(200);
    const adminView = await readJson<Record<string, unknown>>(
      await api("GET", "/settings", { cookie: admin.cookie }),
    );
    expect(adminView).toMatchObject({
      ai_model: "vendor/model",
      ai_daily_limit: 25,
      ai_zdr_only: true,
    });
    const staffView = await readJson<Record<string, unknown>>(
      await api("GET", "/settings", { cookie: staff.cookie }),
    );
    expect(Object.keys(staffView).sort()).toEqual([
      "poc_warn_days",
      "stale_days",
      "usd_idr_rate",
    ]);

    const invalid = await api("PATCH", "/settings", {
      cookie: admin.cookie,
      body: { ai_daily_limit: 5000 },
    });
    expect(invalid.status).toBe(400);
  });

  it("non-admin GET /settings/ai-models dan /ai-usage → 403", async () => {
    const manager = await createTestActor({ role: "manager" });
    expect(
      (await api("GET", "/settings/ai-models", { cookie: manager.cookie }))
        .status,
    ).toBe(403);
    expect(
      (await api("GET", "/settings/ai-usage", { cookie: manager.cookie }))
        .status,
    ).toBe(403);
  });

  it("admin GET /settings/ai-models memetakan respons OpenRouter", async () => {
    const admin = await createTestActor({ role: "staff", isAdmin: true });
    const spy = vi.spyOn(globalThis, "fetch").mockImplementation(
      async () =>
        new Response(
          JSON.stringify({
            data: [
              {
                id: "vendor/b-model",
                name: "B Model",
                context_length: 200000,
                pricing: { prompt: "0.000003", completion: "0.000015" },
              },
              {
                id: "vendor/a-model",
                name: "A Model",
                context_length: 8000,
                pricing: { prompt: "0", completion: "0" },
              },
            ],
          }),
          { headers: { "content-type": "application/json" } },
        ),
    );
    const res = await api("GET", "/settings/ai-models", {
      cookie: admin.cookie,
    });
    expect(res.status).toBe(200);
    expect(await readJson<unknown[]>(res)).toEqual([
      {
        id: "vendor/a-model",
        name: "A Model",
        context_length: 8000,
        prompt_usd_per_mtok: 0,
        completion_usd_per_mtok: 0,
      },
      {
        id: "vendor/b-model",
        name: "B Model",
        context_length: 200000,
        prompt_usd_per_mtok: 3,
        completion_usd_per_mtok: 15,
      },
    ]);
    expect(String(spy.mock.calls[0]?.[0])).toBe(
      "https://openrouter.ai/api/v1/models?supported_parameters=tools",
    );
  });

  it("admin GET /settings/ai-usage menjumlah per orang untuk bulan berjalan", async () => {
    const admin = await createTestActor({ role: "staff", isAdmin: true });
    const user = await createTestActor({ role: "staff" });
    const db = getDb(env);
    const at = Date.parse("2026-05-10T03:00:00Z");
    for (const cost of [0.5, 0.25]) {
      await db.insert(schema.aiUsage).values({
        id: crypto.randomUUID(),
        personnelId: user.actor.personnelId,
        threadId: "t",
        model: "m",
        inputTokens: 100,
        outputTokens: 10,
        costUsd: cost,
        at,
      });
    }
    const res = await api("GET", "/settings/ai-usage?month=2026-05", {
      cookie: admin.cookie,
    });
    expect(res.status).toBe(200);
    const body = await readJson<{
      rows: { personnel_id: string; turns: number; cost_usd: number }[];
      total: { turns: number; cost_usd: number };
    }>(res);
    const row = body.rows.find(
      (r) => r.personnel_id === user.actor.personnelId,
    );
    expect(row).toMatchObject({ turns: 2, cost_usd: 0.75 });
    expect(body.total.turns).toBeGreaterThanOrEqual(2);
  });
});

describe("createChatModel", () => {
  it("permintaan ke OpenRouter membawa data_collection deny, usage include, dan ZDR bila aktif", async () => {
    const bodies: Record<string, unknown>[] = [];
    vi.spyOn(globalThis, "fetch").mockImplementation(async (_input, init) => {
      bodies.push(JSON.parse(String(init?.body)) as Record<string, unknown>);
      return new Response(
        JSON.stringify({
          id: "gen-1",
          model: "vendor/model",
          choices: [
            {
              index: 0,
              finish_reason: "stop",
              message: { role: "assistant", content: "ok" },
            },
          ],
          usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 },
        }),
        { headers: { "content-type": "application/json" } },
      );
    });
    const prompt = [
      {
        role: "user" as const,
        content: [{ type: "text" as const, text: "hi" }],
      },
    ];
    await createChatModel(env, "vendor/model", {
      ai_zdr_only: false,
    }).doGenerate({
      prompt,
    });
    await createChatModel(env, "vendor/model", {
      ai_zdr_only: true,
    }).doGenerate({
      prompt,
    });
    expect(bodies[0]).toMatchObject({
      provider: { data_collection: "deny" },
      usage: { include: true },
    });
    expect(
      (bodies[0]?.provider as Record<string, unknown> | undefined)?.zdr,
    ).toBeUndefined();
    expect(bodies[1]).toMatchObject({
      provider: { data_collection: "deny", zdr: true },
    });
  });
});
