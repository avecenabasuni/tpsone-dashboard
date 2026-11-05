// Model OpenRouter untuk chat AI.
//
// Preferensi provider (`data_collection`, `zdr`) dan usage accounting dibaca
// OpenRouter dari pengaturan model (`openrouter.chat(modelId, settings)`),
// bukan dari `providerOptions` pada panggilan streamText. Karena itu
// `buildProviderOptions` menghasilkan objek pengaturan model.
import { createOpenRouter } from "@openrouter/ai-sdk-provider";
import type { SettingsView } from "../../shared/types";

export type OpenRouterModelSettings = {
  provider: { data_collection: "deny"; zdr?: true };
  usage: { include: true };
};

/**
 * Selalu menolak provider yang menyimpan/melatih dari data (`data_collection:
 * deny`). `zdr` ditambahkan jika admin mengaktifkan ZDR only. `usage.include`
 * meminta biaya (`cost`) di respons untuk tabel `ai_usage`.
 */
export function buildProviderOptions(
  settings: Pick<SettingsView, "ai_zdr_only">,
): OpenRouterModelSettings {
  return {
    provider: {
      data_collection: "deny",
      ...(settings.ai_zdr_only ? { zdr: true as const } : {}),
    },
    usage: { include: true },
  };
}

export function createChatModel(
  env: Env,
  modelId: string,
  settings: Pick<SettingsView, "ai_zdr_only">,
) {
  const openrouter = createOpenRouter({ apiKey: env.OPENROUTER_API_KEY });
  return openrouter.chat(modelId, buildProviderOptions(settings));
}

export type AiModelOption = {
  id: string;
  name: string;
  context_length: number;
  prompt_usd_per_mtok: number;
  completion_usd_per_mtok: number;
};

type RawModel = {
  id?: unknown;
  name?: unknown;
  context_length?: unknown;
  pricing?: { prompt?: unknown; completion?: unknown };
};

const MODELS_URL =
  "https://openrouter.ai/api/v1/models?supported_parameters=tools";
/**
 * `caches.default` hanya ada di runtime Workers. Program TypeScript browser
 * ikut membaca file ini lewat `AppType` dengan tipe DOM, jadi di-cast di sini.
 */
const edgeCache = (): Cache =>
  (caches as unknown as { default: Cache }).default;

const CACHE_KEY = "https://tpsone-dashboard.internal/cache/openrouter-models";

function perMillion(value: unknown): number {
  const n = Number(value);
  return Number.isFinite(n) ? Math.round(n * 1_000_000 * 1000) / 1000 : 0;
}

export function mapModels(body: unknown): AiModelOption[] {
  const data = (body as { data?: unknown }).data;
  if (!Array.isArray(data)) throw new Error("invalid models response");
  return (data as RawModel[])
    .filter((m) => typeof m.id === "string")
    .map((m) => ({
      id: m.id as string,
      name: typeof m.name === "string" ? m.name : (m.id as string),
      context_length:
        typeof m.context_length === "number" ? m.context_length : 0,
      prompt_usd_per_mtok: perMillion(m.pricing?.prompt),
      completion_usd_per_mtok: perMillion(m.pricing?.completion),
    }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

/**
 * Daftar model OpenRouter yang mendukung tools, di-cache 1 jam lewat
 * `caches.default`. Melempar error jika OpenRouter gagal.
 */
export async function fetchAiModels(
  fetchFn: typeof fetch = fetch,
): Promise<AiModelOption[]> {
  const cacheRequest = new Request(CACHE_KEY);
  const cached = await edgeCache().match(cacheRequest);
  if (cached) return (await cached.json()) as AiModelOption[];

  const response = await fetchFn(MODELS_URL, {
    headers: { accept: "application/json" },
  });
  if (!response.ok) throw new Error(`openrouter models ${response.status}`);
  const models = mapModels(await response.json());

  await edgeCache().put(
    cacheRequest,
    new Response(JSON.stringify(models), {
      headers: {
        "content-type": "application/json",
        "cache-control": "max-age=3600",
      },
    }),
  );
  return models;
}
