import { env } from "cloudflare:workers";
import { APICallError } from "ai";
import { convertArrayToReadableStream, MockLanguageModelV4 } from "ai/test";
import { eq } from "drizzle-orm";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { aiProviderCreateSchema } from "../../shared/schemas/ai-provider";
import { handleChat, UPSTREAM_ERROR_TEXT } from "../../worker/ai/chat";
import { resetFailoverCooldown } from "../../worker/ai/failover";
import { sealSecret } from "../../worker/crypto/secret-box";
import { getDb, schema } from "../../worker/db/client";
import { AppError } from "../../worker/errors";
import {
  createAiProvider,
  PROVIDER_CHAIN_KEY,
  setAiProviderChain,
} from "../../worker/services/ai-providers";
import { createTestActor, type TestActor } from "../helpers/create-test-actor";
import { failingModel, scriptedModel, textStep } from "../helpers/mock-model";
import { createServiceCtxForTest } from "../helpers/service-ctx";
import { AUTH_WARMUP_TIMEOUT_MS, warmUpAuth } from "../helpers/warm-up-auth";

beforeAll(warmUpAuth, AUTH_WARMUP_TIMEOUT_MS);

const SECRET = env.AI_PROVIDER_SECRET;
const BUILTIN_MODEL = "vendor/builtin-tes";

type Deps = Parameters<typeof handleChat>[0]["deps"];

function apiError(statusCode: number | undefined, isRetryable = false) {
  let calls = 0;
  const model = new MockLanguageModelV4({
    doStream: async () => {
      calls += 1;
      throw new APICallError({
        message: `HTTP ${statusCode ?? "tanpa status"}`,
        url: "https://provider.test/v1/chat",
        requestBodyValues: {},
        statusCode,
        isRetryable,
      });
    },
  });
  return { model, calls: () => calls };
}

async function setSetting(
  actor: TestActor,
  key: string,
  value: unknown,
): Promise<void> {
  const valueJson = JSON.stringify(value);
  await getDb(env)
    .insert(schema.appSettings)
    .values({
      key,
      valueJson,
      updatedAt: Date.now(),
      updatedBy: actor.actor.personnelId,
    })
    .onConflictDoUpdate({
      target: schema.appSettings.key,
      set: { valueJson },
    });
}

let admin: TestActor;
let user: TestActor;

/** Buat provider dan simpan chain lewat service (jalur yang sama dengan API). */
async function configure(
  names: string[],
  builtinFallback: boolean,
): Promise<Record<string, string>> {
  const ctx = createServiceCtxForTest(admin.actor);
  const ids: Record<string, string> = {};
  for (const name of names) {
    const view = await createAiProvider(
      ctx,
      aiProviderCreateSchema.parse({
        name,
        kind: "anthropic",
        api_key: `sk-rahasia-${name}-1234567890`,
        model: `model-${name}`,
      }),
      SECRET,
    );
    ids[name] = view.id;
  }
  await setAiProviderChain(ctx, {
    order: names.map((name) => ids[name] as string),
    builtin_fallback: builtinFallback,
  });
  return ids;
}

/** Segel ulang API key satu provider dengan secret lain (tak bisa dibuka). */
async function breakKey(id: string) {
  await getDb(env)
    .update(schema.aiProviders)
    .set({
      apiKeySealed: await sealSecret(
        "secret-lain-yang-berbeda-1234567890",
        "sk-x",
      ),
    })
    .where(eq(schema.aiProviders.id, id));
}

async function runChat(deps: Deps) {
  const threadId = crypto.randomUUID();
  const pending: Promise<unknown>[] = [];
  const response = await handleChat({
    ctx: createServiceCtxForTest(user.actor),
    env,
    body: {
      thread_id: threadId,
      message: {
        id: crypto.randomUUID(),
        role: "user" as const,
        parts: [{ type: "text" as const, text: "Halo" }],
      },
    },
    waitUntil: (p) => {
      pending.push(p);
    },
    deps,
  });
  const text = await response.text();
  await Promise.all(pending);
  return { text, threadId };
}

async function usageModels(threadId: string): Promise<string[]> {
  const rows = await getDb(env)
    .select()
    .from(schema.aiUsage)
    .where(eq(schema.aiUsage.threadId, threadId));
  return rows.map((row) => row.model);
}

beforeEach(async () => {
  resetFailoverCooldown();
  const db = getDb(env);
  await db
    .delete(schema.appSettings)
    .where(eq(schema.appSettings.key, PROVIDER_CHAIN_KEY));
  admin = await createTestActor({ role: "manager", isAdmin: true });
  user = await createTestActor({ role: "manager" });
  await setSetting(admin, "ai_model", null);
});

describe("chat failover antar provider", () => {
  it("(a) provider pertama 503, jawaban dari provider kedua dan ai_usage.model = modelId kedua", async () => {
    await configure(["satu", "dua"], true);
    const first = apiError(503);
    const second = scriptedModel([textStep("Jawaban dari dua.")]);
    const { text, threadId } = await runChat({
      createModel: () => {
        throw new Error("bawaan tidak boleh dipakai");
      },
      createProviderModel: (provider) =>
        provider.name === "satu" ? first.model : second.model,
    });
    expect(first.calls()).toBe(1);
    expect(second.callCount()).toBe(1);
    expect(text).toContain("Jawaban dari dua.");
    expect(text).toContain('"answered_by":["dua"]');
    expect(await usageModels(threadId)).toEqual(["anthropic:model-dua"]);
  });

  it("provider pertama sehat: provider kedua tidak dipanggil", async () => {
    await configure(["satu", "dua"], true);
    const first = scriptedModel([textStep("Dari satu.")]);
    const second = scriptedModel([textStep("tidak dipakai")]);
    const { text, threadId } = await runChat({
      createModel: () => first.model,
      createProviderModel: (provider) =>
        provider.name === "satu" ? first.model : second.model,
    });
    expect(text).toContain("Dari satu.");
    expect(second.callCount()).toBe(0);
    expect(await usageModels(threadId)).toEqual(["anthropic:model-satu"]);
  });

  it("401 dan 429 juga failover ke kandidat berikutnya", async () => {
    await configure(["a", "b", "c"], false);
    const a = apiError(401);
    const b = apiError(429);
    const c = scriptedModel([textStep("Dari c.")]);
    const byName = { a: a.model, b: b.model, c: c.model } as const;
    const { text, threadId } = await runChat({
      createModel: () => c.model,
      createProviderModel: (provider) =>
        byName[provider.name as keyof typeof byName],
    });
    expect(text).toContain("Dari c.");
    expect(await usageModels(threadId)).toEqual(["anthropic:model-c"]);
  });

  it("(b) builtin dipakai setelah semua provider gagal bila builtin_fallback true dan ai_model diatur", async () => {
    await configure(["satu", "dua"], true);
    await setSetting(admin, "ai_model", BUILTIN_MODEL);
    const builtin = scriptedModel([textStep("Dari bawaan.")]);
    let builtinModelId = "";
    const { text, threadId } = await runChat({
      createModel: (_env, modelId) => {
        builtinModelId = modelId;
        return builtin.model;
      },
      createProviderModel: () => apiError(503).model,
    });
    expect(builtinModelId).toBe(BUILTIN_MODEL);
    expect(text).toContain("Dari bawaan.");
    expect(text).toContain('"answered_by":["OpenRouter bawaan"]');
    expect(await usageModels(threadId)).toEqual([BUILTIN_MODEL]);
  });

  it("(c) builtin tidak dipakai bila builtin_fallback false dan ada provider: semua gagal = error part", async () => {
    await configure(["satu", "dua"], false);
    await setSetting(admin, "ai_model", BUILTIN_MODEL);
    const builtin = scriptedModel([textStep("tidak boleh")]);
    let builtinCreated = false;
    const { text, threadId } = await runChat({
      createModel: () => {
        builtinCreated = true;
        return builtin.model;
      },
      // Error polos: error ber-statusCode yang gagal total memunculkan unhandled
      // rejection dari AI SDK di runner test (lihat laporan).
      createProviderModel: () => failingModel(),
    });
    expect(builtinCreated).toBe(false);
    expect(builtin.callCount()).toBe(0);
    expect(text).toContain('"type":"error"');
    expect(text).toContain(UPSTREAM_ERROR_TEXT);
    // Giliran gagal tetap dicatat di ai_usage dengan kandidat pertama.
    expect(await usageModels(threadId)).toEqual(["anthropic:model-satu"]);
  });

  it("builtin dipakai sendirian bila tidak ada provider walau builtin_fallback false", async () => {
    await configure([], false);
    await setSetting(admin, "ai_model", BUILTIN_MODEL);
    const builtin = scriptedModel([textStep("Hanya bawaan.")]);
    const { text, threadId } = await runChat({
      createModel: () => builtin.model,
      createProviderModel: () => {
        throw new Error("tidak ada provider");
      },
    });
    expect(text).toContain("Hanya bawaan.");
    expect(await usageModels(threadId)).toEqual([BUILTIN_MODEL]);
  });

  it("(d) tanpa provider dan tanpa ai_model: conflict sebelum model dibuat", async () => {
    let created = false;
    const error = await runChat({
      createModel: () => {
        created = true;
        return scriptedModel([textStep("x")]).model;
      },
      createProviderModel: () => {
        created = true;
        return scriptedModel([textStep("x")]).model;
      },
    }).then(
      () => null,
      (e: unknown) => e,
    );
    expect(error).toBeInstanceOf(AppError);
    expect((error as AppError).code).toBe("conflict");
    expect(created).toBe(false);
  });

  it("provider di chain tapi tanpa ai_model dan fallback true: tetap hanya provider", async () => {
    await configure(["satu"], true);
    const only = { model: failingModel(), calls: () => 0 };
    const { text } = await runChat({
      createModel: () => {
        throw new Error("bawaan tidak boleh dipakai tanpa ai_model");
      },
      createProviderModel: () => only.model,
    });
    expect(text).toContain(UPSTREAM_ERROR_TEXT);
  });

  it("error part di awal stream provider pertama: failover ke provider kedua", async () => {
    await configure(["satu", "dua"], false);
    const erroring = new MockLanguageModelV4({
      doStream: async () => ({
        stream: convertArrayToReadableStream([
          { type: "stream-start", warnings: [] },
          { type: "error", error: new Error("upstream rusak") },
        ] as never[]),
      }),
    });
    const second = scriptedModel([textStep("Dari dua setelah error part.")]);
    const { text, threadId } = await runChat({
      createModel: () => second.model,
      createProviderModel: (provider) =>
        provider.name === "satu" ? erroring : second.model,
    });
    expect(text).toContain("Dari dua setelah error part.");
    expect(text).toContain('"answered_by":["dua"]');
    expect(await usageModels(threadId)).toEqual(["anthropic:model-dua"]);
  });

  it("400 dari provider pertama failover ke provider kedua tanpa cooldown", async () => {
    await configure(["satu", "dua"], false);
    const first = apiError(400);
    const second = scriptedModel([textStep("A.")], () => textStep("B."));
    const provider = (name: string) =>
      name === "satu" ? first.model : second.model;
    await runChat({
      createModel: () => second.model,
      createProviderModel: (p) => provider(p.name),
    });
    const again = await runChat({
      createModel: () => second.model,
      createProviderModel: (p) => provider(p.name),
    });
    expect(again.text).toContain("B.");
    // Tanpa cooldown: provider pertama dicoba lagi di giliran kedua.
    expect(first.calls()).toBe(2);
  });

  it("key tak terbaca + builtin_fallback false + ai_model diatur: 409 dan builtin tidak dipanggil", async () => {
    const ids = await configure(["satu"], false);
    await breakKey(ids.satu as string);
    await setSetting(admin, "ai_model", BUILTIN_MODEL);
    const builtin = scriptedModel([textStep("tidak boleh")]);
    let builtinCreated = false;
    const error = await runChat({
      createModel: () => {
        builtinCreated = true;
        return builtin.model;
      },
      createProviderModel: () => {
        throw new Error("provider tak terbaca tidak boleh dibuat");
      },
    }).then(
      () => null,
      (e: unknown) => e,
    );
    expect(error).toBeInstanceOf(AppError);
    expect((error as AppError).code).toBe("conflict");
    expect((error as AppError).message).toContain(
      "Provider AI tidak bisa dipakai",
    );
    expect(builtinCreated).toBe(false);
    expect(builtin.callCount()).toBe(0);
  });

  it("key tak terbaca + builtin_fallback true + ai_model diatur: builtin menjawab", async () => {
    const ids = await configure(["satu"], true);
    await breakKey(ids.satu as string);
    await setSetting(admin, "ai_model", BUILTIN_MODEL);
    const builtin = scriptedModel([textStep("Bawaan menjawab.")]);
    const { text, threadId } = await runChat({
      createModel: () => builtin.model,
      createProviderModel: () => {
        throw new Error("provider tak terbaca tidak boleh dibuat");
      },
    });
    expect(text).toContain("Bawaan menjawab.");
    expect(await usageModels(threadId)).toEqual([BUILTIN_MODEL]);
  });
});
