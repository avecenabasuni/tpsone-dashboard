// Model bahasa tiruan untuk test chat AI (AI SDK v7: spesifikasi LanguageModelV4).
import { convertArrayToReadableStream, MockLanguageModelV4 } from "ai/test";

const USAGE = {
  inputTokens: { total: 100, noCache: 100, cacheRead: 0, cacheWrite: 0 },
  outputTokens: { total: 20, text: 20, reasoning: 0 },
};

type Chunk = Record<string, unknown>;

export function textStep(text: string, cost = 0.0012): Chunk[] {
  return [
    { type: "stream-start", warnings: [] },
    { type: "text-start", id: "t1" },
    { type: "text-delta", id: "t1", delta: text },
    { type: "text-end", id: "t1" },
    {
      type: "finish",
      finishReason: { unified: "stop", raw: "stop" },
      usage: USAGE,
      providerMetadata: { openrouter: { usage: { cost } } },
    },
  ];
}

export function toolCallStep(
  toolName: string,
  input: unknown,
  toolCallId = crypto.randomUUID(),
  cost = 0.0003,
): Chunk[] {
  return [
    { type: "stream-start", warnings: [] },
    {
      type: "tool-call",
      toolCallId,
      toolName,
      input: JSON.stringify(input),
    },
    {
      type: "finish",
      finishReason: { unified: "tool-calls", raw: "tool_calls" },
      usage: USAGE,
      providerMetadata: { openrouter: { usage: { cost } } },
    },
  ];
}

/**
 * Model yang memainkan `steps` berurutan, satu per panggilan. Setelah habis,
 * `fallback` (jika ada) dipakai untuk setiap panggilan berikutnya.
 */
export function scriptedModel(steps: Chunk[][], fallback?: () => Chunk[]) {
  let calls = 0;
  const model = new MockLanguageModelV4({
    doStream: async () => {
      const chunks = steps[calls] ?? fallback?.();
      calls += 1;
      if (!chunks) throw new Error("tidak ada langkah tiruan tersisa");
      return {
        stream: convertArrayToReadableStream(chunks as never[]),
      };
    },
  });
  return { model, callCount: () => calls };
}

/** Satu langkah dengan beberapa panggilan tool paralel. */
export function toolCallsStep(
  calls: [toolName: string, input: unknown][],
  cost = 0.0003,
): Chunk[] {
  return [
    { type: "stream-start", warnings: [] },
    ...calls.map(([toolName, input]) => ({
      type: "tool-call",
      toolCallId: crypto.randomUUID(),
      toolName,
      input: JSON.stringify(input),
    })),
    {
      type: "finish",
      finishReason: { unified: "tool-calls", raw: "tool_calls" },
      usage: USAGE,
      providerMetadata: { openrouter: { usage: { cost } } },
    },
  ];
}

/** Model yang selalu gagal saat dipanggil. */
export function failingModel() {
  return new MockLanguageModelV4({
    doStream: async () => {
      throw new Error("OpenRouter down");
    },
  });
}
