import { env } from "cloudflare:workers";
import { eq } from "drizzle-orm";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { handleChat } from "../../worker/ai/chat";
import { resetFailoverCooldown } from "../../worker/ai/failover";
import { sealSecret } from "../../worker/crypto/secret-box";
import { getDb, schema } from "../../worker/db/client";
import { AppError } from "../../worker/errors";
import {
  ACTIVE_PROVIDER_KEY,
  createAiProvider,
  loadProviderChain,
  PROVIDER_CHAIN_KEY,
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
  priority: number | null;
};
type ListBody = {
  providers: ProviderBody[];
  builtin: { configured: boolean; model: string | null; fallback: boolean };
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

async function listBody(): Promise<ListBody> {
  const res = await api("GET", "/ai-providers", { cookie: admin.cookie });
  return readJson<ListBody>(res);
}

function putChain(
  cookie: string,
  order: unknown,
  builtinFallback: unknown = true,
) {
  return api("PUT", "/ai-providers/chain", {
    cookie,
    body: { order, builtin_fallback: builtinFallback },
  });
}

async function setChain(order: string[], builtinFallback = true) {
  const res = await putChain(admin.cookie, order, builtinFallback);
  expect(res.status).toBe(200);
  return readJson<ListBody>(res);
}

async function storedChain(): Promise<unknown> {
  const row = await getDb(env).query.appSettings.findFirst({
    where: eq(schema.appSettings.key, PROVIDER_CHAIN_KEY),
  });
  return row ? JSON.parse(row.valueJson) : null;
}

async function setLegacyActive(id: string) {
  await getDb(env)
    .insert(schema.appSettings)
    .values({
      key: ACTIVE_PROVIDER_KEY,
      valueJson: JSON.stringify(id),
      updatedAt: Date.now(),
      updatedBy: admin.actor.personnelId,
    })
    .onConflictDoUpdate({
      target: schema.appSettings.key,
      set: { valueJson: JSON.stringify(id) },
    });
}

beforeEach(async () => {
  resetFailoverCooldown();
  const db = getDb(env);
  await db
    .delete(schema.appSettings)
    .where(eq(schema.appSettings.key, PROVIDER_CHAIN_KEY));
  await db
    .delete(schema.appSettings)
    .where(eq(schema.appSettings.key, ACTIVE_PROVIDER_KEY));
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
      [
        "PUT",
        "/ai-providers/chain",
        { order: [created.id], builtin_fallback: true },
      ],
      ["POST", `/ai-providers/${created.id}/test`],
    ];
    for (const who of [staff, manager]) {
      for (const [method, path, body] of calls) {
        const res = await api(method, path, { cookie: who.cookie, body });
        expect(res.status, `${who.actor.role} ${method} ${path}`).toBe(403);
      }
    }
    expect(await storedChain()).toBeNull();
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

describe("provider AI: urutan failover", () => {
  it("PUT chain mengatur urutan, priority 1..n, lalu mengubah urutan", async () => {
    const a = await createViaApi(anthropicInput({ name: "A" }));
    const b = await createViaApi(anthropicInput({ name: "B" }));
    const c = await createViaApi(anthropicInput({ name: "C" }));

    const first = await setChain([b.id, a.id], false);
    expect(first.providers.map((p) => [p.name, p.priority])).toEqual([
      ["B", 1],
      ["A", 2],
      ["C", null],
    ]);
    expect(first.builtin.fallback).toBe(false);
    expect(await storedChain()).toEqual({
      order: [b.id, a.id],
      builtin_fallback: false,
    });

    const reordered = await setChain([a.id, c.id, b.id]);
    expect(reordered.providers.map((p) => [p.name, p.priority])).toEqual([
      ["A", 1],
      ["C", 2],
      ["B", 3],
    ]);
    expect(reordered.builtin.fallback).toBe(true);
    expect((await listBody()).providers.map((p) => p.id)).toEqual([
      a.id,
      c.id,
      b.id,
    ]);

    const cleared = await setChain([]);
    expect(cleared.providers.every((p) => p.priority === null)).toBe(true);
  });

  it("audit entity setting ai_provider_chain mencatat before/after", async () => {
    const a = await createViaApi(anthropicInput());
    await setChain([a.id], false);
    const rows = await getDb(env)
      .select()
      .from(schema.auditLog)
      .where(eq(schema.auditLog.entityId, PROVIDER_CHAIN_KEY));
    const mine = rows.filter((r) => r.entity === "setting");
    expect(mine.length).toBeGreaterThanOrEqual(1);
    const last = mine[mine.length - 1];
    expect(last?.action).toBe("update");
    expect(JSON.parse(last?.changesJson ?? "{}").after).toEqual({
      order: [a.id],
      builtin_fallback: false,
    });
  });

  it("id tak dikenal ditolak 400 di field order dan chain tidak berubah", async () => {
    const a = await createViaApi(anthropicInput());
    await setChain([a.id]);
    const res = await putChain(admin.cookie, [a.id, "tidak-ada"]);
    expect(res.status).toBe(400);
    const json = await readJson<ErrorBody>(res);
    expect(json.error.code).toBe("validation");
    expect(json.error.fields).toHaveProperty("order");
    expect(await storedChain()).toEqual({
      order: [a.id],
      builtin_fallback: true,
    });
  });

  it("id duplikat ditolak 400", async () => {
    const a = await createViaApi(anthropicInput());
    const res = await putChain(admin.cookie, [a.id, a.id]);
    expect(res.status).toBe(400);
    expect((await readJson<ErrorBody>(res)).error.fields).toHaveProperty(
      "order",
    );
  });

  it("lebih dari 10 id ditolak 400, tepat 10 diterima", async () => {
    const ids: string[] = [];
    for (let n = 0; n < 11; n += 1) {
      ids.push((await createViaApi(anthropicInput({ name: `P${n}` }))).id);
    }
    const tooMany = await putChain(admin.cookie, ids);
    expect(tooMany.status).toBe(400);
    expect((await readJson<ErrorBody>(tooMany)).error.fields).toHaveProperty(
      "order",
    );
    const ok = await putChain(admin.cookie, ids.slice(0, 10));
    expect(ok.status).toBe(200);
  });

  it("builtin_fallback wajib boolean", async () => {
    const res = await putChain(admin.cookie, [], "ya");
    expect(res.status).toBe(400);
  });

  it("non-admin dibalas 403 dan chain tidak berubah", async () => {
    const a = await createViaApi(anthropicInput());
    for (const role of ["staff", "manager"] as const) {
      const user = await createTestActor({ role });
      const res = await putChain(user.cookie, [a.id]);
      expect(res.status, role).toBe(403);
    }
    expect(await storedChain()).toBeNull();
  });

  it("route PUT /ai-providers/active lama sudah tidak ada", async () => {
    const a = await createViaApi(anthropicInput());
    const res = await api("PUT", "/ai-providers/active", {
      cookie: admin.cookie,
      body: { provider_id: a.id },
    });
    expect(res.status).toBe(404);
  });

  it("menghapus provider mengeluarkannya dari chain, urutan lain tetap", async () => {
    const a = await createViaApi(anthropicInput({ name: "A" }));
    const b = await createViaApi(anthropicInput({ name: "B" }));
    const c = await createViaApi(anthropicInput({ name: "C" }));
    await setChain([a.id, b.id, c.id], false);

    // Provider di luar chain: chain tidak berubah.
    const d = await createViaApi(anthropicInput({ name: "D" }));
    await api("DELETE", `/ai-providers/${d.id}`, { cookie: admin.cookie });
    expect(await storedChain()).toEqual({
      order: [a.id, b.id, c.id],
      builtin_fallback: false,
    });

    const del = await api("DELETE", `/ai-providers/${b.id}`, {
      cookie: admin.cookie,
    });
    expect(del.status).toBe(200);
    expect(await storedChain()).toEqual({
      order: [a.id, c.id],
      builtin_fallback: false,
    });
    const list = await listBody();
    expect(list.providers.map((p) => [p.name, p.priority])).toEqual([
      ["A", 1],
      ["C", 2],
    ]);
  });

  it("tanpa chain tersimpan: daftar kosong aktif, fallback bawaan true", async () => {
    await createViaApi(anthropicInput());
    const list = await listBody();
    expect(list.providers.every((p) => p.priority === null)).toBe(true);
    expect(list.builtin.fallback).toBe(true);
  });

  it("ai_provider_id lama dibaca sebagai chain awal [id] dengan fallback false", async () => {
    const a = await createViaApi(anthropicInput({ name: "A" }));
    await createViaApi(anthropicInput({ name: "B" }));
    await setLegacyActive(a.id);

    const list = await listBody();
    expect(list.providers[0]).toMatchObject({ id: a.id, priority: 1 });
    expect(list.providers[1]?.priority).toBeNull();
    expect(list.builtin.fallback).toBe(false);

    const runtime = await loadProviderChain(getDb(env), SECRET);
    expect(runtime.providers.map((p) => p.id)).toEqual([a.id]);
    expect(runtime.builtinFallback).toBe(false);
    expect(runtime.configured).toBe(1);
  });

  it("chain tersimpan menang atas ai_provider_id lama", async () => {
    const a = await createViaApi(anthropicInput({ name: "A" }));
    const b = await createViaApi(anthropicInput({ name: "B" }));
    await setLegacyActive(a.id);
    await setChain([b.id], false);
    const runtime = await loadProviderChain(getDb(env), SECRET);
    expect(runtime.providers.map((p) => p.id)).toEqual([b.id]);
    expect(runtime.builtinFallback).toBe(false);
  });
});

describe("loadProviderChain", () => {
  it("tanpa provider aktif mengembalikan daftar kosong", async () => {
    await createViaApi(anthropicInput());
    expect(await loadProviderChain(getDb(env), SECRET)).toEqual({
      providers: [],
      builtinFallback: true,
      configured: 0,
    });
  });

  it("mengikuti urutan chain dengan API key terdekripsi", async () => {
    const a = await createViaApi(anthropicInput({ name: "A", model: "m-a" }));
    const b = await createViaApi(
      openaiInput({ name: "B", model: "m-b", api_key: KEY_B }),
    );
    await setChain([b.id, a.id], false);
    const runtime = await loadProviderChain(getDb(env), SECRET);
    expect(runtime.builtinFallback).toBe(false);
    expect(
      runtime.providers.map((p) => [p.id, p.kind, p.model, p.apiKey]),
    ).toEqual([
      [b.id, "openai_compatible", "m-b", KEY_B],
      [a.id, "anthropic", "m-a", KEY_A],
    ]);
  });

  it("melewati provider yang API key-nya tidak bisa dibuka (secret lain)", async () => {
    const a = await createViaApi(anthropicInput({ name: "A" }));
    const b = await createViaApi(anthropicInput({ name: "B" }));
    const c = await createViaApi(anthropicInput({ name: "C" }));
    await setChain([a.id, b.id, c.id]);
    await getDb(env)
      .update(schema.aiProviders)
      .set({
        apiKeySealed: await sealSecret(
          "secret-lain-yang-berbeda-1234567890",
          KEY_A,
        ),
      })
      .where(eq(schema.aiProviders.id, b.id));
    const runtime = await loadProviderChain(getDb(env), SECRET);
    expect(runtime.providers.map((p) => p.id)).toEqual([a.id, c.id]);
  });

  it("configured menghitung provider di chain yang barisnya ada, termasuk key tak terbaca", async () => {
    const a = await createViaApi(anthropicInput({ name: "A" }));
    const b = await createViaApi(anthropicInput({ name: "B" }));
    await setChain([a.id, b.id]);
    await getDb(env)
      .update(schema.aiProviders)
      .set({
        apiKeySealed: await sealSecret(
          "secret-lain-yang-berbeda-1234567890",
          KEY_A,
        ),
      })
      .where(eq(schema.aiProviders.id, b.id));
    const runtime = await loadProviderChain(getDb(env), SECRET);
    expect(runtime.providers.map((p) => p.id)).toEqual([a.id]);
    expect(runtime.configured).toBe(2);
    expect((await loadProviderChain(getDb(env), SECRET)).configured).toBe(2);
  });

  it("id di chain yang barisnya hilang dilewati", async () => {
    const a = await createViaApi(anthropicInput());
    await getDb(env)
      .insert(schema.appSettings)
      .values({
        key: PROVIDER_CHAIN_KEY,
        valueJson: JSON.stringify({
          order: ["hantu", a.id],
          builtin_fallback: true,
        }),
        updatedAt: Date.now(),
        updatedBy: admin.actor.personnelId,
      })
      .onConflictDoUpdate({
        target: schema.appSettings.key,
        set: {
          valueJson: JSON.stringify({
            order: ["hantu", a.id],
            builtin_fallback: true,
          }),
        },
      });
    const runtime = await loadProviderChain(getDb(env), SECRET);
    expect(runtime.providers.map((p) => p.id)).toEqual([a.id]);
    const list = await listBody();
    expect(list.providers.find((p) => p.id === a.id)?.priority).toBe(1);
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

describe("chat memakai chain provider", () => {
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

  it("dengan provider di chain dan tanpa ai_model, chat berhasil dan createProviderModel menerima key terdekripsi + model", async () => {
    const created = await createViaApi(
      anthropicInput({ model: "claude-aktif" }),
    );
    await setChain([created.id]);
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

  it("tanpa provider di chain dan tanpa ai_model, chat gagal conflict 'Model AI belum diatur'", async () => {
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
    expect((error as AppError).message).toContain("Model AI belum diatur");
  });
});
