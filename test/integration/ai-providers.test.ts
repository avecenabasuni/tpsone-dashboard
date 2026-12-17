import { env } from "cloudflare:workers";
import { eq } from "drizzle-orm";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { handleChat } from "../../worker/ai/chat";
import { getDb, schema } from "../../worker/db/client";
import { AppError } from "../../worker/errors";
import {
  ACTIVE_PROVIDER_KEY,
  createAiProvider,
  loadActiveProvider,
  testAiProvider,
} from "../../worker/services/ai-providers";
import { api, type ErrorBody, readJson } from "../helpers/api";
import { createTestActor, type TestActor } from "../helpers/create-test-actor";
import { scriptedModel, textStep } from "../helpers/mock-model";
import { createServiceCtxForTest } from "../helpers/service-ctx";
import { AUTH_WARMUP_TIMEOUT_MS, warmUpAuth } from "../helpers/warm-up-auth";

beforeAll(warmUpAuth, AUTH_WARMUP_TIMEOUT_MS);

const KEY_A = "sk-rahasia-AAAA1111BBBB2222";
const KEY_B = "sk-rahasia-baru-CCCC3333DDDD4444";
const SECRET = env.AI_PROVIDER_SECRET;

type ProviderBody = {
  id: string;
  name: string;
  kind: string;
  base_url: string | null;
  api_key_hint: string;
  model: string;
};
type ListBody = {
  active_id: string | null;
  providers: ProviderBody[];
  builtin: { configured: boolean; model: string | null };
};

const openaiInput = (overrides: Record<string, unknown> = {}) => ({
  name: "Gateway OpenAI",
  kind: "openai_compatible",
  base_url: "https://llm.example.com/v1/",
  api_key: KEY_A,
  model: "gpt-tes",
  ...overrides,
});
const anthropicInput = (overrides: Record<string, unknown> = {}) => ({
  name: "Claude",
  kind: "anthropic",
  api_key: KEY_A,
  model: "claude-tes",
  ...overrides,
});

let admin: TestActor;

async function createViaApi(body: unknown): Promise<ProviderBody> {
  const res = await api("POST", "/ai-providers", {
    cookie: admin.cookie,
    body,
  });
  expect(res.status).toBe(201);
  return readJson<ProviderBody>(res);
}

async function rowOf(id: string) {
  const row = await getDb(env).query.aiProviders.findFirst({
    where: eq(schema.aiProviders.id, id),
  });
  if (!row) throw new Error(`provider ${id} tidak ada`);
  return row;
}

async function activeId(): Promise<string | null> {
  const res = await api("GET", "/ai-providers", { cookie: admin.cookie });
  return (await readJson<ListBody>(res)).active_id;
}

beforeEach(async () => {
  admin = await createTestActor({ role: "manager", isAdmin: true });
});

describe("provider AI: akses", () => {
  it("staff dan manager non-admin dibalas 403 untuk semua endpoint", async () => {
    const staff = await createTestActor({ role: "staff" });
    const manager = await createTestActor({ role: "manager" });
    const created = await createViaApi(anthropicInput());
    const calls: [string, string, unknown?][] = [
      ["GET", "/ai-providers"],
      ["POST", "/ai-providers", anthropicInput({ name: "Lain" })],
      ["PATCH", `/ai-providers/${created.id}`, { name: "Ubah" }],
      ["DELETE", `/ai-providers/${created.id}`],
      ["PUT", "/ai-providers/active", { provider_id: created.id }],
      ["POST", `/ai-providers/${created.id}/test`],
    ];
    for (const who of [staff, manager]) {
      for (const [method, path, body] of calls) {
        const res = await api(method, path, { cookie: who.cookie, body });
        expect(res.status, `${who.actor.role} ${method} ${path}`).toBe(403);
      }
    }
    expect(await activeId()).toBeNull();
    expect((await rowOf(created.id)).name).toBe("Claude");
  });
});

describe("provider AI: buat dan sembunyikan API key", () => {
  it("kedua jenis dibuat 201, key tidak bocor, hint 4 karakter terakhir, DB tersegel v1.", async () => {
    const oa = await createViaApi(openaiInput());
    const an = await createViaApi(anthropicInput({ api_key: KEY_B }));
    expect(oa.base_url).toBe("https://llm.example.com/v1");
    expect(an.base_url).toBeNull();
    expect(oa.api_key_hint).toBe(`…${KEY_A.slice(-4)}`);
    expect(an.api_key_hint).toBe(`…${KEY_B.slice(-4)}`);

    const list = await api("GET", "/ai-providers", { cookie: admin.cookie });
    const listBody = await readJson<ListBody>(list);
    expect(listBody.providers).toHaveLength(2);

    const sealedA = (await rowOf(oa.id)).apiKeySealed;
    const sealedB = (await rowOf(an.id)).apiKeySealed;
    for (const payload of [oa, an, listBody]) {
      const text = JSON.stringify(payload);
      expect(text).not.toContain(KEY_A);
      expect(text).not.toContain(KEY_B);
      expect(text).not.toContain(sealedA);
      expect(text).not.toContain(sealedB);
      expect(text).not.toContain("api_key_sealed");
    }
    expect(sealedA.startsWith("v1.")).toBe(true);
    expect(sealedB.startsWith("v1.")).toBe(true);
    expect(sealedA).not.toContain(KEY_A);
    expect(sealedB).not.toContain(KEY_B);
  });
});

describe("provider AI: validasi", () => {
  async function expectBad(body: unknown, field: string) {
    const res = await api("POST", "/ai-providers", {
      cookie: admin.cookie,
      body,
    });
    expect(res.status).toBe(400);
    const json = await readJson<ErrorBody>(res);
    expect(json.error.fields).toHaveProperty(field);
  }

  it("openai_compatible tanpa base_url ditolak 400 di field base_url", async () => {
    await expectBad(openaiInput({ base_url: undefined }), "base_url");
  });

  it("base_url http:// ditolak 400", async () => {
    await expectBad(
      openaiInput({ base_url: "http://llm.example.com/v1" }),
      "base_url",
    );
  });

  it("api_key pendek ditolak 400", async () => {
    await expectBad(anthropicInput({ api_key: "pendek" }), "api_key");
  });
});

describe("provider AI: ubah dan audit", () => {
  it("PATCH tanpa api_key mempertahankan sealed lama; dengan api_key mengganti sealed dan hint", async () => {
    const created = await createViaApi(openaiInput());
    const before = (await rowOf(created.id)).apiKeySealed;

    const keep = await api("PATCH", `/ai-providers/${created.id}`, {
      cookie: admin.cookie,
      body: { name: "Nama Baru", api_key: "" },
    });
    expect(keep.status).toBe(200);
    const keepRow = await rowOf(created.id);
    expect(keepRow.apiKeySealed).toBe(before);
    expect(keepRow.name).toBe("Nama Baru");
    expect(keepRow.apiKeyHint).toBe(`…${KEY_A.slice(-4)}`);

    const change = await api("PATCH", `/ai-providers/${created.id}`, {
      cookie: admin.cookie,
      body: { api_key: KEY_B },
    });
    expect(change.status).toBe(200);
    const changeText = JSON.stringify(await readJson(change));
    expect(changeText).not.toContain(KEY_B);
    const changed = await rowOf(created.id);
    expect(changed.apiKeySealed).not.toBe(before);
    expect(changed.apiKeySealed.startsWith("v1.")).toBe(true);
    expect(changed.apiKeyHint).toBe(`…${KEY_B.slice(-4)}`);
  });

  it("audit_log entity ai_provider tidak memuat API key", async () => {
    const created = await createViaApi(openaiInput());
    await api("PATCH", `/ai-providers/${created.id}`, {
      cookie: admin.cookie,
      body: { api_key: KEY_B, model: "gpt-baru" },
    });
    await api("DELETE", `/ai-providers/${created.id}`, {
      cookie: admin.cookie,
    });

    const rows = await getDb(env)
      .select()
      .from(schema.auditLog)
      .where(eq(schema.auditLog.entity, "ai_provider"));
    const mine = rows.filter((r) => r.entityId === created.id);
    expect(mine.map((r) => r.action).sort()).toEqual([
      "create",
      "delete",
      "update",
    ]);
    for (const row of mine) {
      expect(row.changesJson).not.toContain(KEY_A);
      expect(row.changesJson).not.toContain(KEY_B);
    }
    const update = mine.find((r) => r.action === "update");
    expect(update?.changesJson).toContain("api_key_changed");
  });
});

describe("provider AI: provider aktif", () => {
  it("PUT active mengatur, null mereset, id tak dikenal 404", async () => {
    const created = await createViaApi(anthropicInput());
    const set = await api("PUT", "/ai-providers/active", {
      cookie: admin.cookie,
      body: { provider_id: created.id },
    });
    expect(set.status).toBe(200);
    expect((await readJson<ListBody>(set)).active_id).toBe(created.id);

    const unknown = await api("PUT", "/ai-providers/active", {
      cookie: admin.cookie,
      body: { provider_id: "tidak-ada" },
    });
    expect(unknown.status).toBe(404);
    expect(await activeId()).toBe(created.id);

    const reset = await api("PUT", "/ai-providers/active", {
      cookie: admin.cookie,
      body: { provider_id: null },
    });
    expect(reset.status).toBe(200);
    expect((await readJson<ListBody>(reset)).active_id).toBeNull();
  });

  it("menghapus provider aktif mengembalikan active_id ke null", async () => {
    const a = await createViaApi(anthropicInput());
    const b = await createViaApi(anthropicInput({ name: "Cadangan" }));
    await api("PUT", "/ai-providers/active", {
      cookie: admin.cookie,
      body: { provider_id: a.id },
    });
    // Menghapus provider non-aktif tidak mengubah yang aktif.
    await api("DELETE", `/ai-providers/${b.id}`, { cookie: admin.cookie });
    expect(await activeId()).toBe(a.id);

    const del = await api("DELETE", `/ai-providers/${a.id}`, {
      cookie: admin.cookie,
    });
    expect(del.status).toBe(200);
    expect(await activeId()).toBeNull();
    const setting = await getDb(env).query.appSettings.findFirst({
      where: eq(schema.appSettings.key, ACTIVE_PROVIDER_KEY),
    });
    expect(setting?.valueJson).toBe("null");
  });
});

describe("testAiProvider", () => {
  type Call = { url: string; headers: Record<string, string> };

  function fakeFetcher(respond: () => Response | Promise<Response>) {
    const calls: Call[] = [];
    const fetcher = (async (
      url: string | URL | Request,
      init?: RequestInit,
    ) => {
      calls.push({
        url: String(url),
        headers: init?.headers as Record<string, string>,
      });
      return respond();
    }) as typeof fetch;
    return { calls, fetcher };
  }

  async function seed(input: Record<string, unknown>) {
    const ctx = createServiceCtxForTest(admin.actor);
    const parsed = (
      await import("../../shared/schemas/ai-provider")
    ).aiProviderCreateSchema.parse(input);
    const view = await createAiProvider(ctx, parsed, SECRET);
    return { ctx, id: view.id };
  }

  it("200 dengan daftar model: ok true, header Bearer berisi key terdekripsi, URL <base>/models", async () => {
    const { ctx, id } = await seed(openaiInput({ model: "gpt-tes" }));
    const { calls, fetcher } = fakeFetcher(() =>
      Response.json({ data: [{ id: "gpt-tes" }, { id: "lain" }] }),
    );
    const result = await testAiProvider(ctx, id, SECRET, fetcher);
    expect(result.ok).toBe(true);
    expect(result.models).toEqual(["gpt-tes", "lain"]);
    expect(result.message).toContain("gpt-tes tersedia");
    expect(calls).toHaveLength(1);
    expect(calls[0]?.url).toBe("https://llm.example.com/v1/models");
    expect(calls[0]?.headers.authorization).toBe(`Bearer ${KEY_A}`);
  });

  it("model tidak ada di daftar: ok true dengan pesan peringatan", async () => {
    const { ctx, id } = await seed(openaiInput({ model: "tidak-terdaftar" }));
    const { fetcher } = fakeFetcher(() =>
      Response.json({ data: [{ id: "lain" }] }),
    );
    const result = await testAiProvider(ctx, id, SECRET, fetcher);
    expect(result.ok).toBe(true);
    expect(result.message).toContain("tidak ada di daftar");
  });

  it("anthropic memakai header x-api-key dan base URL bawaan", async () => {
    const { ctx, id } = await seed(anthropicInput());
    const { calls, fetcher } = fakeFetcher(() =>
      Response.json({ data: [{ id: "claude-tes" }] }),
    );
    const result = await testAiProvider(ctx, id, SECRET, fetcher);
    expect(result.ok).toBe(true);
    expect(calls[0]?.url).toContain("https://api.anthropic.com/v1/models");
    expect(calls[0]?.headers["x-api-key"]).toBe(KEY_A);
    expect(calls[0]?.headers.authorization).toBeUndefined();
  });

  it("401 menghasilkan ok false dengan pesan API key ditolak tanpa membocorkan key", async () => {
    const { ctx, id } = await seed(openaiInput());
    const { fetcher } = fakeFetcher(
      () => new Response(`bad key ${KEY_A}`, { status: 401 }),
    );
    const result = await testAiProvider(ctx, id, SECRET, fetcher);
    expect(result.ok).toBe(false);
    expect(result.message).toContain("API key ditolak");
    expect(JSON.stringify(result)).not.toContain(KEY_A);
  });

  it("error jaringan menghasilkan ok false", async () => {
    const { ctx, id } = await seed(openaiInput());
    const { fetcher } = fakeFetcher(() => {
      throw new TypeError(`gagal konek ${KEY_A}`);
    });
    const result = await testAiProvider(ctx, id, SECRET, fetcher);
    expect(result.ok).toBe(false);
    expect(result.message).toContain("tidak bisa dihubungi");
    expect(JSON.stringify(result)).not.toContain(KEY_A);
  });

  it("actor non-admin ditolak sebelum fetcher dipanggil", async () => {
    const { id } = await seed(openaiInput());
    const manager = await createTestActor({ role: "manager" });
    const { calls, fetcher } = fakeFetcher(() => Response.json({ data: [] }));
    const error = await testAiProvider(
      createServiceCtxForTest(manager.actor),
      id,
      SECRET,
      fetcher,
    ).then(
      () => null,
      (e: unknown) => e,
    );
    expect(error).toBeInstanceOf(AppError);
    expect((error as AppError).code).toBe("forbidden");
    expect(calls).toHaveLength(0);
  });
});

describe("chat memakai provider aktif", () => {
  function chatBody() {
    return {
      thread_id: crypto.randomUUID(),
      message: {
        id: crypto.randomUUID(),
        role: "user" as const,
        parts: [{ type: "text" as const, text: "Halo" }],
      },
    };
  }

  async function runChat(
    actor: TestActor,
    deps: Parameters<typeof handleChat>[0]["deps"],
  ) {
    const pending: Promise<unknown>[] = [];
    const response = await handleChat({
      ctx: createServiceCtxForTest(actor.actor),
      env,
      body: chatBody(),
      waitUntil: (p) => {
        pending.push(p);
      },
      deps,
    });
    const text = await response.text();
    await Promise.all(pending);
    return text;
  }

  it("dengan provider aktif dan tanpa ai_model, chat berhasil dan createProviderModel menerima key terdekripsi + model", async () => {
    const created = await createViaApi(
      anthropicInput({ model: "claude-aktif" }),
    );
    await api("PUT", "/ai-providers/active", {
      cookie: admin.cookie,
      body: { provider_id: created.id },
    });
    const user = await createTestActor({ role: "manager" });
    const { model } = scriptedModel([textStep("Halo dari provider.")]);
    const seen: { apiKey: string; model: string; kind: string }[] = [];
    const text = await runChat(user, {
      createModel: () => {
        throw new Error("OpenRouter bawaan tidak boleh dipakai");
      },
      createProviderModel: (provider) => {
        seen.push({
          apiKey: provider.apiKey,
          model: provider.model,
          kind: provider.kind,
        });
        return model;
      },
    });
    expect(text).toContain("Halo dari provider.");
    expect(seen).toEqual([
      { apiKey: KEY_A, model: "claude-aktif", kind: "anthropic" },
    ]);
  });

  it("tanpa provider aktif dan tanpa ai_model, chat gagal conflict 'Model AI belum dipilih'", async () => {
    const user = await createTestActor({ role: "manager" });
    const { model } = scriptedModel([textStep("tidak dipakai")]);
    const error = await runChat(user, {
      createModel: () => model,
      createProviderModel: () => model,
    }).then(
      () => null,
      (e: unknown) => e,
    );
    expect(error).toBeInstanceOf(AppError);
    expect((error as AppError).code).toBe("conflict");
    expect((error as AppError).message).toContain("Model AI belum dipilih");
  });

  it("loadActiveProvider mengembalikan null bila tidak ada yang aktif", async () => {
    expect(await loadActiveProvider(getDb(env), SECRET)).toBeNull();
  });
});
