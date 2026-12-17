// Provider AI yang diatur admin di menu API (OpenAI-compatible, Anthropic).
//
// - Semua fungsi publik kecuali `loadProviderChain` khusus admin
//   (`canManageAiProviders`), dicek di sini, bukan di route.
// - API key disimpan terenkripsi (`sealSecret`) dan tidak pernah dikirim balik
//   ke client, ditulis ke audit, atau ke log. Audit hanya mencatat bahwa key
//   berubah.
// - Urutan failover disimpan di app_settings `ai_provider_chain`
//   ({ order, builtin_fallback }). Provider di luar `order` nonaktif. Tanpa
//   provider aktif, Asisten memakai OpenRouter bawaan (OPENROUTER_API_KEY).
//   Nilai lama `ai_provider_id` dibaca sebagai urutan awal.
import { asc, eq, inArray } from "drizzle-orm";
import { DEFAULT_BASE_URL } from "../../shared/ai-provider";
import type {
  AiProviderChainInput,
  AiProviderCreateInput,
  AiProviderUpdateInput,
} from "../../shared/schemas/ai-provider";
import type {
  AiProvidersResponse,
  AiProviderTestResult,
  AiProviderView,
} from "../../shared/types";
import { openSecret, sealSecret, secretHint } from "../crypto/secret-box";
import { type Db, schema } from "../db/client";
import type { AiProvider } from "../db/schema";
import { AppError } from "../errors";
import { canManageAiProviders } from "../policy";
import { auditStatement } from "./audit";
import type { ServiceCtx } from "./context";
import { loadSettings } from "./settings";

const { aiProviders, appSettings } = schema;

/** Kunci app_settings lama (satu provider aktif), dibaca untuk migrasi. */
export const ACTIVE_PROVIDER_KEY = "ai_provider_id";
/** Kunci app_settings urutan failover. */
export const PROVIDER_CHAIN_KEY = "ai_provider_chain";

type ProviderChain = { order: string[]; builtinFallback: boolean };
const AUDIT_ENTITY = "ai_provider";
const TEST_TIMEOUT_MS = 10_000;
const MAX_TEST_MODELS = 100;

/** Provider aktif yang siap dipakai chat (API key sudah dibuka). */
export type ActiveAiProvider = {
  id: string;
  kind: AiProvider["kind"];
  name: string;
  baseUrl: string;
  apiKey: string;
  model: string;
};

function assertAdmin(ctx: ServiceCtx): void {
  if (!canManageAiProviders(ctx.actor)) {
    throw new AppError("forbidden", "Menu API hanya untuk admin.");
  }
}

function toView(row: AiProvider, order: string[] = []): AiProviderView {
  const index = order.indexOf(row.id);
  return {
    id: row.id,
    name: row.name,
    kind: row.kind,
    base_url: row.baseUrl,
    api_key_hint: row.apiKeyHint,
    model: row.model,
    updated_at: row.updatedAt,
    priority: index < 0 ? null : index + 1,
  };
}

/** Base URL efektif: isian admin, atau bawaan jenis provider. */
function baseUrlOf(row: Pick<AiProvider, "kind" | "baseUrl">): string {
  const url = row.baseUrl ?? DEFAULT_BASE_URL[row.kind];
  if (!url) {
    throw new AppError(
      "conflict",
      "Base URL provider belum diisi. Lengkapi di menu API.",
    );
  }
  return url;
}

async function readSetting(db: Db, key: string): Promise<unknown> {
  const row = await db.query.appSettings.findFirst({
    where: eq(appSettings.key, key),
  });
  if (!row) return undefined;
  try {
    return JSON.parse(row.valueJson) as unknown;
  } catch {
    return undefined;
  }
}

function parseChain(value: unknown): ProviderChain | null {
  if (typeof value !== "object" || value === null) return null;
  const { order, builtin_fallback } = value as Record<string, unknown>;
  if (!Array.isArray(order) || typeof builtin_fallback !== "boolean") {
    return null;
  }
  return {
    order: order.filter((id): id is string => typeof id === "string"),
    builtinFallback: builtin_fallback,
  };
}

/**
 * Urutan failover tersimpan. Belum pernah disimpan: provider aktif lama
 * (`ai_provider_id`) jadi satu-satunya, OpenRouter bawaan sebagai cadangan.
 */
async function readChain(db: Db): Promise<ProviderChain> {
  const stored = parseChain(await readSetting(db, PROVIDER_CHAIN_KEY));
  if (stored) return stored;
  const legacy = await readSetting(db, ACTIVE_PROVIDER_KEY);
  const hasLegacy = typeof legacy === "string" && legacy.length > 0;
  // Dulu provider aktif menggantikan OpenRouter sepenuhnya: jangan diam-diam
  // mengirim data ke OpenRouter sebelum admin memilih cadangan itu.
  return {
    order: hasLegacy ? [legacy] : [],
    builtinFallback: !hasLegacy,
  };
}

function writeChain(ctx: ServiceCtx, chain: ProviderChain) {
  const valueJson = JSON.stringify({
    order: chain.order,
    builtin_fallback: chain.builtinFallback,
  });
  return ctx.db
    .insert(appSettings)
    .values({
      key: PROVIDER_CHAIN_KEY,
      valueJson,
      updatedAt: ctx.now,
      updatedBy: ctx.actor.personnelId,
    })
    .onConflictDoUpdate({
      target: appSettings.key,
      set: { valueJson, updatedAt: ctx.now, updatedBy: ctx.actor.personnelId },
    });
}

async function loadRow(db: Db, id: string): Promise<AiProvider> {
  const row = await db.query.aiProviders.findFirst({
    where: eq(aiProviders.id, id),
  });
  if (!row) {
    throw new AppError("not_found", "Provider AI tidak ditemukan.");
  }
  return row;
}

/** `GET /api/ai-providers`. */
export async function listAiProviders(
  ctx: ServiceCtx,
): Promise<AiProvidersResponse> {
  assertAdmin(ctx);
  const [rows, chain, settings] = await Promise.all([
    ctx.db.select().from(aiProviders).orderBy(asc(aiProviders.name)),
    readChain(ctx.db),
    loadSettings(ctx.db),
  ]);
  const order = chain.order.filter((id) => rows.some((row) => row.id === id));
  const views = rows.map((row) => toView(row, order));
  // Aktif sesuai urutan dulu, lalu nonaktif urut nama.
  views.sort(
    (a, b) =>
      (a.priority ?? Number.MAX_SAFE_INTEGER) -
      (b.priority ?? Number.MAX_SAFE_INTEGER),
  );
  return {
    providers: views,
    builtin: {
      configured: settings.ai_model !== null,
      model: settings.ai_model,
      fallback: chain.builtinFallback,
    },
  };
}

/** `POST /api/ai-providers`. */
export async function createAiProvider(
  ctx: ServiceCtx,
  input: AiProviderCreateInput,
  secret: string | undefined,
): Promise<AiProviderView> {
  assertAdmin(ctx);
  const row: AiProvider = {
    id: crypto.randomUUID(),
    name: input.name,
    kind: input.kind,
    baseUrl: input.base_url ?? null,
    apiKeySealed: await sealSecret(secret, input.api_key),
    apiKeyHint: secretHint(input.api_key),
    model: input.model,
    createdAt: ctx.now,
    updatedAt: ctx.now,
    updatedBy: ctx.actor.personnelId,
  };
  await ctx.db.batch([
    ctx.db.insert(aiProviders).values(row),
    auditStatement(ctx, null, AUDIT_ENTITY, row.id, "create", {
      after: {
        name: row.name,
        kind: row.kind,
        base_url: row.baseUrl,
        model: row.model,
        api_key_set: true,
      },
    }),
  ]);
  return toView(row);
}

/** `PATCH /api/ai-providers/:id`. API key kosong = tetap. */
export async function updateAiProvider(
  ctx: ServiceCtx,
  id: string,
  input: AiProviderUpdateInput,
  secret: string | undefined,
): Promise<AiProviderView> {
  assertAdmin(ctx);
  const current = await loadRow(ctx.db, id);
  const next: Partial<AiProvider> = {};
  const before: Record<string, unknown> = {};
  const after: Record<string, unknown> = {};
  if (input.name !== undefined && input.name !== current.name) {
    next.name = input.name;
    before.name = current.name;
    after.name = input.name;
  }
  if (input.base_url !== undefined && input.base_url !== current.baseUrl) {
    if (current.kind === "openai_compatible" && !input.base_url) {
      throw new AppError("validation", "Input tidak valid", {
        base_url: "Base URL wajib diisi untuk provider OpenAI-compatible.",
      });
    }
    next.baseUrl = input.base_url;
    before.base_url = current.baseUrl;
    after.base_url = input.base_url;
  }
  if (input.model !== undefined && input.model !== current.model) {
    next.model = input.model;
    before.model = current.model;
    after.model = input.model;
  }
  if (input.api_key !== undefined) {
    next.apiKeySealed = await sealSecret(secret, input.api_key);
    next.apiKeyHint = secretHint(input.api_key);
    after.api_key_changed = true;
  }
  if (Object.keys(next).length === 0) return toView(current);
  const updated = { ...current, ...next, updatedAt: ctx.now };
  await ctx.db.batch([
    ctx.db
      .update(aiProviders)
      .set({ ...next, updatedAt: ctx.now, updatedBy: ctx.actor.personnelId })
      .where(eq(aiProviders.id, id)),
    auditStatement(ctx, null, AUDIT_ENTITY, id, "update", { before, after }),
  ]);
  return toView(updated);
}

/** `DELETE /api/ai-providers/:id`. Provider aktif yang dihapus = kembali ke bawaan. */
export async function deleteAiProvider(
  ctx: ServiceCtx,
  id: string,
): Promise<{ id: string }> {
  assertAdmin(ctx);
  const current = await loadRow(ctx.db, id);
  const chain = await readChain(ctx.db);
  await ctx.db.batch([
    ctx.db.delete(aiProviders).where(eq(aiProviders.id, id)),
    ...(chain.order.includes(id)
      ? [
          writeChain(ctx, {
            ...chain,
            order: chain.order.filter((other) => other !== id),
          }),
        ]
      : []),
    auditStatement(ctx, null, AUDIT_ENTITY, id, "delete", {
      snapshot: toView(current),
    }),
  ]);
  return { id };
}

/** `PUT /api/ai-providers/chain`: urutan failover dan cadangan bawaan. */
export async function setAiProviderChain(
  ctx: ServiceCtx,
  input: AiProviderChainInput,
): Promise<AiProvidersResponse> {
  assertAdmin(ctx);
  if (input.order.length > 0) {
    const rows = await ctx.db
      .select({ id: aiProviders.id })
      .from(aiProviders)
      .where(inArray(aiProviders.id, input.order));
    if (rows.length !== input.order.length) {
      throw new AppError("validation", "Input tidak valid", {
        order: "Ada provider yang tidak ditemukan. Muat ulang halaman.",
      });
    }
  }
  const previous = await readChain(ctx.db);
  const next: ProviderChain = {
    order: input.order,
    builtinFallback: input.builtin_fallback,
  };
  await ctx.db.batch([
    writeChain(ctx, next),
    auditStatement(ctx, null, "setting", PROVIDER_CHAIN_KEY, "update", {
      before: {
        order: previous.order,
        builtin_fallback: previous.builtinFallback,
      },
      after: { order: next.order, builtin_fallback: next.builtinFallback },
    }),
  ]);
  return listAiProviders(ctx);
}

/** Endpoint daftar model dan header autentikasi per jenis provider. */
function modelsRequest(provider: ActiveAiProvider): {
  url: string;
  headers: Record<string, string>;
} {
  if (provider.kind === "anthropic") {
    return {
      url: `${provider.baseUrl}/models?limit=${MAX_TEST_MODELS}`,
      headers: {
        "x-api-key": provider.apiKey,
        "anthropic-version": "2023-06-01",
      },
    };
  }
  return {
    url: `${provider.baseUrl}/models`,
    headers: { authorization: `Bearer ${provider.apiKey}` },
  };
}

/**
 * `POST /api/ai-providers/:id/test`: memanggil endpoint daftar model dengan
 * API key tersimpan. Pesan gagal tidak memuat API key atau isi respons.
 */
export async function testAiProvider(
  ctx: ServiceCtx,
  id: string,
  secret: string | undefined,
  fetcher: typeof fetch = fetch,
): Promise<AiProviderTestResult> {
  assertAdmin(ctx);
  const provider = await openProvider(await loadRow(ctx.db, id), secret);
  const request = modelsRequest(provider);
  let response: Response;
  try {
    response = await fetcher(request.url, {
      headers: request.headers,
      signal: AbortSignal.timeout(TEST_TIMEOUT_MS),
    });
  } catch {
    return {
      ok: false,
      message: "Provider tidak bisa dihubungi. Periksa base URL dan koneksi.",
      models: [],
    };
  }
  if (response.status === 401 || response.status === 403) {
    return {
      ok: false,
      message: "API key ditolak provider (401/403).",
      models: [],
    };
  }
  if (!response.ok) {
    return {
      ok: false,
      message: `Provider membalas HTTP ${response.status}.`,
      models: [],
    };
  }
  let models: string[] = [];
  try {
    const body = (await response.json()) as { data?: { id?: unknown }[] };
    models = (body.data ?? [])
      .map((item) => item.id)
      .filter((value): value is string => typeof value === "string")
      .slice(0, MAX_TEST_MODELS);
  } catch {
    // Endpoint tersambung tapi tidak mengembalikan daftar model JSON.
  }
  const listed = models.includes(provider.model);
  return {
    ok: true,
    message:
      models.length === 0
        ? "Terhubung. Daftar model tidak tersedia dari provider ini."
        : listed
          ? `Terhubung. Model ${provider.model} tersedia.`
          : `Terhubung, tapi model ${provider.model} tidak ada di daftar provider. Periksa nama model.`,
    models,
  };
}

async function openProvider(
  row: AiProvider,
  secret: string | undefined,
): Promise<ActiveAiProvider> {
  return {
    id: row.id,
    kind: row.kind,
    name: row.name,
    baseUrl: baseUrlOf(row),
    apiKey: await openSecret(secret, row.apiKeySealed),
    model: row.model,
  };
}

/** Rantai provider untuk satu giliran chat. */
export type ProviderChainRuntime = {
  /** Provider aktif sesuai urutan, API key sudah dibuka. */
  providers: ActiveAiProvider[];
  /** OpenRouter bawaan dipakai sebagai cadangan terakhir. */
  builtinFallback: boolean;
  /**
   * Jumlah provider di urutan yang masih ada, termasuk yang key-nya tidak bisa
   * dibuka. > 0 berarti admin memakai provider sendiri, jadi OpenRouter hanya
   * boleh dipakai bila `builtinFallback`.
   */
  configured: number;
};

/**
 * Rantai failover untuk Asisten AI. Dipakai chat untuk semua pengguna (tanpa
 * cek admin); hanya dibaca server. Provider yang API key-nya tidak bisa dibuka
 * (mis. secret server diganti) dilewati dan dicatat di log tanpa isi key.
 */
export async function loadProviderChain(
  db: Db,
  secret: string | undefined,
): Promise<ProviderChainRuntime> {
  const chain = await readChain(db);
  if (chain.order.length === 0) {
    return {
      providers: [],
      builtinFallback: chain.builtinFallback,
      configured: 0,
    };
  }
  const rows = await db
    .select()
    .from(aiProviders)
    .where(inArray(aiProviders.id, chain.order));
  const providers: ActiveAiProvider[] = [];
  for (const id of chain.order) {
    const row = rows.find((candidate) => candidate.id === id);
    if (!row) continue;
    try {
      providers.push(await openProvider(row, secret));
    } catch {
      console.log(
        JSON.stringify({
          level: "warn",
          event: "ai_provider_unreadable",
          providerId: row.id,
        }),
      );
    }
  }
  return {
    providers,
    builtinFallback: chain.builtinFallback,
    configured: rows.length,
  };
}
