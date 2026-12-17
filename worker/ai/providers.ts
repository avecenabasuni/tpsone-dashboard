// Model chat dari provider AI yang diatur admin di menu API.
import { createAnthropic } from "@ai-sdk/anthropic";
import { createOpenAICompatible } from "@ai-sdk/openai-compatible";
import type { LanguageModel } from "ai";
import type { ActiveAiProvider } from "../services/ai-providers";

/** Model chat untuk provider aktif (OpenAI-compatible atau Anthropic). */
export function createProviderModel(provider: ActiveAiProvider): LanguageModel {
  if (provider.kind === "anthropic") {
    return createAnthropic({
      apiKey: provider.apiKey,
      baseURL: provider.baseUrl,
    })(provider.model);
  }
  return createOpenAICompatible({
    name: "radar-provider",
    baseURL: provider.baseUrl,
    apiKey: provider.apiKey,
    // Minta jumlah token di respons streaming (dipakai tabel ai_usage).
    includeUsage: true,
  }).chatModel(provider.model);
}
