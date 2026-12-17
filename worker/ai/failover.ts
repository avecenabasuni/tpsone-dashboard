// Failover provider AI: satu model yang mencoba provider sesuai urutan.
//
// Gagal = provider error sebelum isi jawaban pertama (teks, reasoning, atau
// tool call) keluar: HTTP 4xx/5xx termasuk key salah dan 429, jaringan,
// timeout, atau event `error` di awal stream (mis. Anthropic overloaded).
// Error setelah isi pertama tidak di-failover: sebagian jawaban sudah terkirim
// ke user, jadi mengulang di provider lain akan menggandakan isi.
//
// Provider yang gagal karena masalah provider (401/403/408/429/5xx, jaringan,
// timeout) di-skip sementara (cooldown) di isolate Worker ini. Error yang
// spesifik ke permintaan (400/404/422) tetap failover tanpa cooldown. Cooldown
// best-effort: isolate lain tidak tahu, dan provider yang sedang cooldown tetap
// dicoba paling akhir bila semua yang lain gagal.
import type { LanguageModel } from "ai";

type ModelV4 = Extract<LanguageModel, { specificationVersion: "v4" }>;
type CallOptions = Parameters<ModelV4["doStream"]>[0];
type StreamResult = Awaited<ReturnType<ModelV4["doStream"]>>;
type StreamPart =
  StreamResult["stream"] extends ReadableStream<infer P> ? P : never;

/** Part pembuka stream yang belum berisi jawaban. */
const PREAMBLE_PARTS = new Set(["stream-start", "response-metadata"]);

export type FailoverCandidate = {
  /** Kunci stabil untuk cooldown, mis. ID provider atau "builtin". */
  key: string;
  /** Nama untuk ditampilkan, mis. "Claude (Anthropic)". */
  label: string;
  /** ID model untuk tabel ai_usage, mis. "anthropic:claude-sonnet-5-5". */
  modelId: string;
  model: LanguageModel;
};

export type FailoverHooks = {
  now?: () => number;
  /** Batas tunggu sampai provider mulai merespons, per percobaan. */
  connectTimeoutMs?: number;
  onAttemptFailed?: (candidate: FailoverCandidate, error: unknown) => void;
  onSelected?: (candidate: FailoverCandidate) => void;
};

export const FAILOVER_COOLDOWN_MS = 2 * 60 * 1000;
const DEFAULT_CONNECT_TIMEOUT_MS = 30_000;

const cooldownUntil = new Map<string, number>();

/** Untuk test: kosongkan status cooldown. */
export function resetFailoverCooldown(): void {
  cooldownUntil.clear();
}

/** Kode status HTTP dari error AI SDK (APICallError), bila ada. */
export function statusOf(error: unknown): number | null {
  if (typeof error === "object" && error !== null && "statusCode" in error) {
    const status = (error as { statusCode?: unknown }).statusCode;
    return typeof status === "number" ? status : null;
  }
  return null;
}

/** Gagal karena provider (bukan karena isi permintaan): pantas di-cooldown. */
export function isProviderFailure(error: unknown): boolean {
  const status = statusOf(error);
  if (status === null) return true;
  return (
    status === 401 ||
    status === 403 ||
    status === 408 ||
    status === 429 ||
    status >= 500
  );
}

class ConnectTimeoutError extends Error {
  constructor(ms: number) {
    super(`Provider tidak merespons dalam ${Math.round(ms / 1000)} detik.`);
    this.name = "ConnectTimeoutError";
  }
}

function asV4(candidate: FailoverCandidate): ModelV4 {
  const { model } = candidate;
  if (typeof model === "string" || model.specificationVersion !== "v4") {
    throw new Error(`Model ${candidate.label} tidak didukung untuk failover.`);
  }
  return model as ModelV4;
}

/** Urutan percobaan: yang tidak sedang cooldown dulu, yang cooldown paling akhir. */
function attemptOrder(
  candidates: FailoverCandidate[],
  now: number,
): FailoverCandidate[] {
  const ready = candidates.filter(
    (c) => (cooldownUntil.get(c.key) ?? 0) <= now,
  );
  const cooling = candidates.filter((c) => !ready.includes(c));
  return [...ready, ...cooling];
}

/**
 * Jalankan satu panggilan dengan batas waktu koneksi. Abort dari client
 * tetap diteruskan; timeout hanya membatalkan percobaan ini.
 */
async function withConnectTimeout<T>(
  call: (signal: AbortSignal) => PromiseLike<T>,
  timeoutMs: number,
  outer: AbortSignal | undefined,
): Promise<T> {
  if (outer?.aborted) throw outer.reason;
  const controller = new AbortController();
  const abortFromOuter = () => controller.abort(outer?.reason);
  outer?.addEventListener("abort", abortFromOuter, { once: true });
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      const error = new ConnectTimeoutError(timeoutMs);
      controller.abort(error);
      reject(error);
    }, timeoutMs);
  });
  try {
    return await Promise.race([call(controller.signal), timeout]);
  } catch (error) {
    // Percobaan gagal: lepas sambungan abort ke client.
    outer?.removeEventListener("abort", abortFromOuter);
    throw error;
  } finally {
    // Listener abort dari client sengaja dibiarkan: stream yang sudah berjalan
    // tetap harus berhenti saat client membatalkan.
    if (timer !== undefined) clearTimeout(timer);
  }
}

/**
 * Baca stream sampai isi jawaban pertama. Event `error` sebelum itu dilempar
 * supaya failover mencoba provider berikutnya; part yang sudah dibaca
 * dikirim ulang di depan stream baru.
 */
async function peekStream(result: StreamResult): Promise<StreamResult> {
  const reader = result.stream.getReader();
  const buffered: StreamPart[] = [];
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    if (value.type === "error") {
      await reader.cancel().catch(() => undefined);
      throw value.error ?? new Error("Provider mengirim error.");
    }
    buffered.push(value);
    if (!PREAMBLE_PARTS.has(value.type)) break;
  }
  const stream = new ReadableStream<StreamPart>({
    start(controller) {
      for (const part of buffered) controller.enqueue(part);
    },
    async pull(controller) {
      const { done, value } = await reader.read();
      if (done) controller.close();
      else controller.enqueue(value);
    },
    cancel(reason) {
      return reader.cancel(reason);
    },
  });
  return { ...result, stream };
}

/**
 * Model gabungan untuk `streamText`. Selalu membungkus (juga untuk satu
 * kandidat) supaya timeout, `onSelected`, dan cek error awal stream sama.
 */
export function createFailoverModel(
  candidates: FailoverCandidate[],
  hooks: FailoverHooks = {},
): LanguageModel {
  if (candidates.length === 0) {
    throw new Error("Tidak ada provider AI untuk failover.");
  }
  const models = new Map(candidates.map((c) => [c.key, asV4(c)]));
  const first = models.get(candidates[0]?.key ?? "") as ModelV4;
  const now = hooks.now ?? Date.now;
  const timeoutMs = hooks.connectTimeoutMs ?? DEFAULT_CONNECT_TIMEOUT_MS;

  async function attempt<T>(
    options: CallOptions,
    call: (model: ModelV4, options: CallOptions) => PromiseLike<T>,
  ): Promise<T> {
    let lastError: unknown = null;
    for (const candidate of attemptOrder(candidates, now())) {
      const model = models.get(candidate.key) as ModelV4;
      try {
        const result = await withConnectTimeout(
          (signal) => call(model, { ...options, abortSignal: signal }),
          timeoutMs,
          options.abortSignal,
        );
        cooldownUntil.delete(candidate.key);
        hooks.onSelected?.(candidate);
        return result;
      } catch (error) {
        // User membatalkan: jangan coba provider lain.
        if (options.abortSignal?.aborted) throw error;
        lastError = error;
        if (isProviderFailure(error)) {
          cooldownUntil.set(candidate.key, now() + FAILOVER_COOLDOWN_MS);
        }
        hooks.onAttemptFailed?.(candidate, error);
      }
    }
    throw lastError;
  }

  return {
    specificationVersion: "v4",
    provider: "radar-failover",
    modelId: candidates.map((c) => c.modelId).join(" > "),
    // Dengan cadangan, URL file tidak boleh diteruskan mentah: provider
    // cadangan belum tentu mendukungnya, jadi AI SDK mengunduhnya dulu.
    supportedUrls: candidates.length > 1 ? {} : first.supportedUrls,
    // Catatan: untuk doGenerate, batas waktu berlaku sampai seluruh jawaban
    // selesai (chat memakai doStream).
    doGenerate: (options) =>
      attempt(options, (model, opts) => model.doGenerate(opts)),
    doStream: (options) =>
      attempt(options, async (model, opts) =>
        peekStream(await model.doStream(opts)),
      ),
  } satisfies ModelV4;
}
