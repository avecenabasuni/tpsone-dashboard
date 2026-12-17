// Model AI untuk satu permintaan (chat, import Google): rantai failover dari
// Settings > API & AI, dengan OpenRouter bawaan sebagai cadangan terakhir bila
// diizinkan. Dipakai bersama supaya aturan pemilihan model hanya ada di sini.
import type { LanguageModel } from "ai";
import type { SettingsView } from "../../shared/types";
import { AppError } from "../errors";
import {
  type ActiveAiProvider,
  loadProviderChain,
} from "../services/ai-providers";
import type { ServiceCtx } from "../services/context";
import {
  createFailoverModel,
  type FailoverCandidate,
  statusOf,
} from "./failover";
import { createProviderModel } from "./providers";

export type ModelDeps = {
  /** Model OpenRouter bawaan. */
  createModel: (
    env: Env,
    modelId: string,
    settings: Pick<SettingsView, "ai_zdr_only">,
  ) => LanguageModel;
  /** Model dari provider di Settings > API & AI. */
  createProviderModel?: (provider: ActiveAiProvider) => LanguageModel;
};

export type RequestModel = {
  model: LanguageModel;
  candidates: FailoverCandidate[];
  /** Provider yang benar-benar menjawab, urut pertama dipakai. */
  answeredBy: FailoverCandidate[];
  /** Retry bawaan AI SDK hanya bila tidak ada cadangan. */
  maxRetries: number;
};

export async function buildRequestModel(
  ctx: ServiceCtx,
  env: Env,
  settings: SettingsView,
  deps: ModelDeps,
  requestId?: string,
): Promise<RequestModel> {
  const chain = await loadProviderChain(ctx.db, env.AI_PROVIDER_SECRET);
  const candidates: FailoverCandidate[] = chain.providers.map((provider) => ({
    key: provider.id,
    label: provider.name,
    modelId: `${provider.kind}:${provider.model}`,
    model: (deps.createProviderModel ?? createProviderModel)(provider),
  }));
  // Bila admin memakai provider sendiri (walau key-nya sedang tidak bisa
  // dibuka), OpenRouter hanya dipakai kalau diizinkan sebagai cadangan.
  if (settings.ai_model && (chain.configured === 0 || chain.builtinFallback)) {
    candidates.push({
      key: "builtin",
      label: "OpenRouter bawaan",
      modelId: settings.ai_model,
      model: deps.createModel(env, settings.ai_model, settings),
    });
  }
  if (candidates.length === 0) {
    throw new AppError(
      "conflict",
      chain.configured > 0
        ? "Provider AI tidak bisa dipakai (API key tidak terbaca). Admin perlu memeriksa Settings > API & AI."
        : "Model AI belum diatur. Admin perlu mengaktifkan provider di Settings > API & AI.",
    );
  }
  const answeredBy: FailoverCandidate[] = [];
  const model = createFailoverModel(candidates, {
    onSelected: (candidate) => {
      if (!answeredBy.includes(candidate)) answeredBy.push(candidate);
    },
    onAttemptFailed: (candidate, error) => {
      console.log(
        JSON.stringify({
          level: "warn",
          event: "ai_provider_failover",
          requestId: requestId ?? "unknown",
          provider: candidate.key,
          status: statusOf(error),
          errorName: error instanceof Error ? error.name : typeof error,
        }),
      );
    },
  });
  return {
    model,
    candidates,
    answeredBy,
    maxRetries: candidates.length > 1 ? 0 : 2,
  };
}
