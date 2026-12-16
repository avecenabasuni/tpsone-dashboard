import { env } from "cloudflare:workers";
import { eq } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import { handleChat, MAX_STEPS } from "../../worker/ai/chat";
import { getDb, schema } from "../../worker/db/client";
import { AppError } from "../../worker/errors";
import { loadRecentMessages } from "../../worker/services/chat-store";
import type { ServiceCtx } from "../../worker/services/context";
import { countingDb } from "../helpers/counting-db";
import { createTestActor, type TestActor } from "../helpers/create-test-actor";
import {
  failingModel,
  scriptedModel,
  textStep,
  toolCallStep,
  toolCallsStep,
} from "../helpers/mock-model";
import { firstTenantScope, orgScopeFor } from "../helpers/service-ctx";
import { AUTH_WARMUP_TIMEOUT_MS, warmUpAuth } from "../helpers/warm-up-auth";

beforeAll(warmUpAuth, AUTH_WARMUP_TIMEOUT_MS);

async function setSetting(
  actor: TestActor,
  key: string,
  value: unknown,
): Promise<void> {
  await getDb(env)
    .insert(schema.appSettings)
    .values({
      key,
      valueJson: JSON.stringify(value),
      updatedAt: Date.now(),
      updatedBy: actor.actor.personnelId,
    })
    .onConflictDoUpdate({
      target: schema.appSettings.key,
      set: { valueJson: JSON.stringify(value) },
    });
}

function makeCtx(actor: TestActor, now = Date.now()): ServiceCtx {
  return {
    db: getDb(env),
    actor: actor.actor,
    source: "manual",
    now,
    tenants: firstTenantScope(),
    org: orgScopeFor(actor.actor),
  };
}

function body(threadId: string, text = "Halo") {
  return {
    thread_id: threadId,
    message: {
      id: crypto.randomUUID(),
      role: "user" as const,
      parts: [{ type: "text" as const, text }],
    },
  };
}

type RunOptions = {
  ctx: ServiceCtx;
  threadId?: string;
  model: ReturnType<typeof scriptedModel>["model"];
  onCreate?: (modelId: string, settings: { ai_zdr_only: boolean }) => void;
};

async function run(options: RunOptions) {
  const pending: Promise<unknown>[] = [];
  const response = await handleChat({
    ctx: options.ctx,
    env,
    body: body(options.threadId ?? crypto.randomUUID()),
    waitUntil: (p) => {
      pending.push(p);
    },
    deps: {
      createModel: (_env, modelId, settings) => {
        options.onCreate?.(modelId, settings);
        return options.model;
      },
    },
  });
  const text = await response.text();
  await Promise.all(pending);
  return { response, text };
}

async function rowsFor(threadId: string) {
  const db = getDb(env);
  const messages = await db
    .select()
    .from(schema.chatMessages)
    .where(eq(schema.chatMessages.threadId, threadId));
  const usage = await db
    .select()
    .from(schema.aiUsage)
    .where(eq(schema.aiUsage.threadId, threadId));
  return { messages, usage };
}

async function expectAppError(
  promise: Promise<unknown>,
  code: string,
): Promise<void> {
  const error = await promise.then(
    () => null,
    (e: unknown) => e,
  );
  expect(error).toBeInstanceOf(AppError);
  expect((error as AppError).code).toBe(code);
}

describe("handleChat", () => {
  it("(a,c,g) tool dipanggil, model = ai_model, 2 pesan dan 1 baris ai_usage tersimpan", async () => {
    const actor = await createTestActor({ role: "manager" });
    await setSetting(actor, "ai_model", "vendor/model-tes");
    const threadId = crypto.randomUUID();
    const { model } = scriptedModel([
      toolCallStep("search_projects", { status: "all", limit: 5 }),
      textStep("Tidak ada project."),
    ]);
    let usedModel = "";
    const { text } = await run({
      ctx: makeCtx(actor),
      threadId,
      model,
      onCreate: (id) => {
        usedModel = id;
      },
    });
    expect(usedModel).toBe("vendor/model-tes");
    expect(text).toContain("search_projects");
    expect(text).toContain("Tidak ada project.");

    const { messages, usage } = await rowsFor(threadId);
    expect(messages.map((m) => m.role).sort()).toEqual(["assistant", "user"]);
    expect(usage).toHaveLength(1);
    expect(usage[0]).toMatchObject({
      model: "vendor/model-tes",
      inputTokens: 200,
      outputTokens: 40,
      personnelId: actor.actor.personnelId,
    });
    expect(usage[0]?.costUsd).toBeCloseTo(0.0015, 6);
  });

  it("(b) model yang selalu memanggil tool berhenti tepat di 8 langkah", async () => {
    const actor = await createTestActor({ role: "manager" });
    await setSetting(actor, "ai_model", "vendor/model-tes");
    const { model, callCount } = scriptedModel([], () =>
      toolCallStep("search_projects", { status: "all", limit: 1 }),
    );
    await run({ ctx: makeCtx(actor), model });
    expect(callCount()).toBe(MAX_STEPS);
  });

  it("(d) batas harian: 2 pesan user hari ini → rate_limited, model tidak dipanggil; batas hari Jakarta", async () => {
    const actor = await createTestActor({ role: "staff" });
    await setSetting(actor, "ai_model", "vendor/model-tes");
    await setSetting(actor, "ai_daily_limit", 2);
    const threadId = crypto.randomUUID();
    const now = Date.parse("2026-06-01T16:59:00Z");
    const db = getDb(env);
    await db.insert(schema.chatThreads).values({
      id: threadId,
      personnelId: actor.actor.personnelId,
      title: "t",
      createdAt: now,
      updatedAt: now,
    });
    const add = (createdAt: number) =>
      db.insert(schema.chatMessages).values({
        id: crypto.randomUUID(),
        threadId,
        role: "user",
        partsJson: JSON.stringify([{ type: "text", text: `m${createdAt}` }]),
        createdAt,
      });
    // now = 2026-06-01 23:59 WIB. Pesan 31 Mei 23:59 WIB tidak dihitung.
    await add(Date.parse("2026-05-31T16:59:00Z"));
    // 1 Juni 00:00 WIB dan satu lagi sesudahnya dihitung.
    await add(Date.parse("2026-05-31T17:00:00Z"));
    await add(Date.parse("2026-06-01T10:00:00Z"));

    const { model, callCount } = scriptedModel([textStep("x")]);
    await expectAppError(
      run({ ctx: makeCtx(actor, now), threadId, model }),
      "rate_limited",
    );
    expect(callCount()).toBe(0);

    // Dengan batas 3, pesan baru masih lolos (hanya 2 yang dihitung).
    await setSetting(actor, "ai_daily_limit", 3);
    await run({ ctx: makeCtx(actor, now), threadId, model });
    expect(callCount()).toBe(1);
  });

  it("(e) thread milik orang lain → forbidden", async () => {
    const owner = await createTestActor({ role: "staff" });
    const other = await createTestActor({ role: "manager", isAdmin: true });
    await setSetting(owner, "ai_model", "vendor/model-tes");
    const threadId = crypto.randomUUID();
    const first = scriptedModel([textStep("ok")]);
    await run({ ctx: makeCtx(owner), threadId, model: first.model });

    const second = scriptedModel([textStep("tidak boleh")]);
    await expectAppError(
      run({ ctx: makeCtx(other), threadId, model: second.model }),
      "forbidden",
    );
    expect(second.callCount()).toBe(0);
  });

  it("(f) ai_model null → conflict sebelum model dipanggil", async () => {
    const actor = await createTestActor({ role: "staff" });
    await setSetting(actor, "ai_model", null);
    const { model, callCount } = scriptedModel([textStep("x")]);
    await expectAppError(run({ ctx: makeCtx(actor), model }), "conflict");
    expect(callCount()).toBe(0);
  });

  it("(h) ZDR diteruskan ke pembuat model saat ai_zdr_only true", async () => {
    const actor = await createTestActor({ role: "staff" });
    await setSetting(actor, "ai_model", "vendor/model-tes");
    await setSetting(actor, "ai_zdr_only", true);
    let seen: { ai_zdr_only: boolean } | null = null;
    await run({
      ctx: makeCtx(actor),
      model: scriptedModel([textStep("ok")]).model,
      onCreate: (_id, settings) => {
        seen = settings;
      },
    });
    expect(seen).toEqual({
      ai_zdr_only: true,
      ai_model: "vendor/model-tes",
      ai_daily_limit: 50,
      stale_days: 14,
      poc_warn_days: 30,
    });
  });

  it("(i) model melempar error → stream membawa error part, pesan user tetap tersimpan", async () => {
    const actor = await createTestActor({ role: "staff" });
    await setSetting(actor, "ai_model", "vendor/model-tes");
    const threadId = crypto.randomUUID();
    const { text } = await run({
      ctx: makeCtx(actor),
      threadId,
      model: failingModel(),
    });
    expect(text).toContain('"type":"error"');
    expect(text).toContain("AI sedang tidak bisa dihubungi");
    const { messages } = await rowsFor(threadId);
    expect(messages.map((m) => m.role)).toEqual(["user"]);
  });

  it("(j) jalur terburuk tool database tetap ≤ 40 query D1 per giliran", async () => {
    const actor = await createTestActor({ role: "manager" });
    await setSetting(actor, "ai_model", "vendor/model-tes");
    const counter = countingDb();
    // Setiap langkah memanggil 5 tool database paralel, sampai 8 langkah.
    const { model, callCount } = scriptedModel([], () =>
      toolCallsStep(
        Array.from({ length: 5 }, () => ["funnel_summary", { month: "all" }]),
      ),
    );
    const { text } = await run({
      ctx: { ...makeCtx(actor), db: counter.db },
      model,
    });
    expect(callCount()).toBe(MAX_STEPS);
    expect(counter.count()).toBeLessThanOrEqual(40);
    expect(text).toContain("budget_exhausted");
  });
});

describe("loadRecentMessages", () => {
  it("riwayat yang dipotong 20 pesan selalu diawali pesan user", async () => {
    const actor = await createTestActor({ role: "staff" });
    const threadId = crypto.randomUUID();
    const now = Date.now();
    const db = getDb(env);
    await db.insert(schema.chatThreads).values({
      id: threadId,
      personnelId: actor.actor.personnelId,
      title: "panjang",
      createdAt: now,
      updatedAt: now,
    });
    // 21 pesan berselang-seling user/assistant, diakhiri pesan user.
    for (let i = 0; i < 21; i += 1) {
      await db.insert(schema.chatMessages).values({
        id: crypto.randomUUID(),
        threadId,
        role: i % 2 === 0 ? "user" : "assistant",
        partsJson: JSON.stringify([{ type: "text", text: `m${i}` }]),
        createdAt: now + i,
      });
    }
    const history = await loadRecentMessages(makeCtx(actor, now), threadId);
    expect(history).toHaveLength(19);
    expect(history[0]?.role).toBe("user");
    expect(history[0]?.parts).toEqual([{ type: "text", text: "m2" }]);
    expect(history.at(-1)?.parts).toEqual([{ type: "text", text: "m20" }]);
  });
});
