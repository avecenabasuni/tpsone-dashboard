import { APICallError, streamText } from "ai";
import { convertArrayToReadableStream, MockLanguageModelV4 } from "ai/test";
import { afterEach, describe, expect, it } from "vitest";
import {
  createFailoverModel,
  FAILOVER_COOLDOWN_MS,
  type FailoverCandidate,
  isProviderFailure,
  resetFailoverCooldown,
  statusOf,
} from "../../worker/ai/failover";

const USAGE = {
  inputTokens: { total: 10, noCache: 10, cacheRead: 0, cacheWrite: 0 },
  outputTokens: { total: 2, text: 2, reasoning: 0 },
};

function okModel(text: string) {
  let calls = 0;
  const model = new MockLanguageModelV4({
    doStream: async () => {
      calls += 1;
      return {
        stream: convertArrayToReadableStream([
          { type: "stream-start", warnings: [] },
          { type: "text-start", id: "t" },
          { type: "text-delta", id: "t", delta: text },
          { type: "text-end", id: "t" },
          {
            type: "finish",
            finishReason: { unified: "stop", raw: "stop" },
            usage: USAGE,
          },
        ]),
      };
    },
  });
  return { model, calls: () => calls };
}

function failingModel(statusCode: number) {
  let calls = 0;
  const model = new MockLanguageModelV4({
    doStream: async () => {
      calls += 1;
      throw new APICallError({
        message: `HTTP ${statusCode}`,
        url: "https://provider.test/v1/chat",
        requestBodyValues: {},
        statusCode,
        isRetryable: statusCode >= 500,
      });
    },
  });
  return { model, calls: () => calls };
}

function hangingModel() {
  const model = new MockLanguageModelV4({
    doStream: (options) =>
      new Promise((_, reject) => {
        options.abortSignal?.addEventListener("abort", () =>
          reject(new Error("aborted")),
        );
      }),
  });
  return { model };
}

function candidate(key: string, model: MockLanguageModelV4): FailoverCandidate {
  return { key, label: key, modelId: `test:${key}`, model };
}

async function run(model: ReturnType<typeof createFailoverModel>) {
  const result = streamText({ model, prompt: "halo", maxRetries: 0 });
  return await result.text;
}

afterEach(() => resetFailoverCooldown());

describe("failover provider AI", () => {
  it("memakai provider utama bila berhasil", async () => {
    const primary = okModel("dari utama");
    const backup = okModel("dari cadangan");
    const selected: string[] = [];
    const text = await run(
      createFailoverModel(
        [candidate("a", primary.model), candidate("b", backup.model)],
        { onSelected: (c) => selected.push(c.key) },
      ),
    );
    expect(text).toBe("dari utama");
    expect(backup.calls()).toBe(0);
    expect(selected).toEqual(["a"]);
  });

  it.each([401, 429, 500, 503])(
    "pindah ke cadangan saat utama gagal HTTP %i",
    async (status) => {
      const primary = failingModel(status);
      const backup = okModel("dari cadangan");
      const failed: (number | null)[] = [];
      const text = await run(
        createFailoverModel(
          [candidate("a", primary.model), candidate("b", backup.model)],
          { onAttemptFailed: (_c, error) => failed.push(statusOf(error)) },
        ),
      );
      expect(text).toBe("dari cadangan");
      expect(failed).toEqual([status]);
    },
  );

  it("pindah ke cadangan saat utama tidak merespons (timeout)", async () => {
    const backup = okModel("dari cadangan");
    const text = await run(
      createFailoverModel(
        [candidate("a", hangingModel().model), candidate("b", backup.model)],
        { connectTimeoutMs: 20 },
      ),
    );
    expect(text).toBe("dari cadangan");
  });

  it("provider yang baru gagal dicoba paling akhir selama cooldown", async () => {
    let now = 1_000;
    const primary = failingModel(503);
    const backup = okModel("ok");
    const make = () =>
      createFailoverModel(
        [candidate("a", primary.model), candidate("b", backup.model)],
        { now: () => now },
      );
    await run(make());
    expect(primary.calls()).toBe(1);
    // Masih cooldown: utama tidak dicoba lebih dulu.
    await run(make());
    expect(primary.calls()).toBe(1);
    // Cooldown lewat: utama dicoba lagi.
    now += FAILOVER_COOLDOWN_MS + 1;
    await run(make());
    expect(primary.calls()).toBe(2);
  });

  it("semua provider gagal: error provider terakhir diteruskan", async () => {
    const model = createFailoverModel([
      candidate("a", failingModel(500).model),
      candidate("b", failingModel(401).model),
    ]);
    if (typeof model === "string" || model.specificationVersion !== "v4") {
      throw new Error("model failover harus v4");
    }
    let caught: unknown = null;
    try {
      await model.doStream({
        prompt: [{ role: "user", content: [{ type: "text", text: "halo" }] }],
      });
    } catch (error) {
      caught = error;
    }
    expect(statusOf(caught)).toBe(401);
  });

  it("error di awal stream (sebelum isi jawaban) ikut failover", async () => {
    const overloaded = new MockLanguageModelV4({
      doStream: async () => ({
        stream: convertArrayToReadableStream([
          { type: "stream-start", warnings: [] },
          { type: "error", error: new Error("overloaded_error") },
        ]),
      }),
    });
    const backup = okModel("dari cadangan");
    const failed: string[] = [];
    const text = await run(
      createFailoverModel(
        [candidate("a", overloaded), candidate("b", backup.model)],
        { onAttemptFailed: (c) => failed.push(c.key) },
      ),
    );
    expect(text).toBe("dari cadangan");
    expect(failed).toEqual(["a"]);
  });

  it("error 400 tetap failover tetapi tanpa cooldown", async () => {
    const primary = failingModel(400);
    const backup = okModel("ok");
    const make = () =>
      createFailoverModel([
        candidate("a", primary.model),
        candidate("b", backup.model),
      ]);
    await run(make());
    await run(make());
    // Tanpa cooldown: utama tetap dicoba lebih dulu di giliran kedua.
    expect(primary.calls()).toBe(2);
    expect(isProviderFailure({ statusCode: 400 })).toBe(false);
    expect(isProviderFailure({ statusCode: 503 })).toBe(true);
    expect(isProviderFailure(new Error("network"))).toBe(true);
  });

  it("isi jawaban setelah part pembuka tetap utuh", async () => {
    const text = await run(
      createFailoverModel([candidate("a", okModel("utuh sekali").model)]),
    );
    expect(text).toBe("utuh sekali");
  });

  it("menolak daftar kosong", () => {
    expect(() => createFailoverModel([])).toThrow();
  });
});
