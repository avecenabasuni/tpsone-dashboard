// Jenis provider AI yang bisa diatur admin di menu API.
//
// - openai_compatible: endpoint yang mengikuti API OpenAI (/chat/completions),
//   misalnya OpenAI, OpenRouter, DeepSeek, Groq, atau gateway internal.
// - anthropic: API Anthropic (Claude).
// Tanpa provider aktif, Asisten AI memakai OpenRouter bawaan server.

export const AI_PROVIDER_KINDS = ["openai_compatible", "anthropic"] as const;
export type AiProviderKind = (typeof AI_PROVIDER_KINDS)[number];

export const AI_PROVIDER_KIND_LABELS: Record<AiProviderKind, string> = {
  openai_compatible: "OpenAI-compatible",
  anthropic: "Anthropic",
};

/** Base URL bawaan per jenis; OpenAI-compatible wajib diisi admin. */
export const DEFAULT_BASE_URL: Record<AiProviderKind, string | null> = {
  openai_compatible: null,
  anthropic: "https://api.anthropic.com/v1",
};
