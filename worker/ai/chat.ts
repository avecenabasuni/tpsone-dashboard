// Handler `POST /api/chat`.
//
// Urutan: cek model → cek batas harian → thread dan pesan user → muat
// riwayat dan tim → streamText → simpan hasil di onEnd. Pesan user disimpan
// SEBELUM streaming, supaya ikut dihitung di batas harian dan tetap ada jika
// OpenRouter gagal.
import {
  convertToModelMessages,
  type LanguageModel,
  stepCountIs,
  streamText,
  type UIMessage,
} from "ai";
import { todayJakarta } from "../../shared/dates";
import type { ChatRequest } from "../../shared/schemas/chat";
import type { SettingsView } from "../../shared/types";
import { AppError } from "../errors";
import {
  type ActiveAiProvider,
  loadActiveProvider,
} from "../services/ai-providers";
import {
  applyApprovalDecisions,
  countUserMessagesToday,
  ensureThread,
  loadRecentMessages,
  saveAssistantAndUsage,
  saveUserMessage,
} from "../services/chat-store";
import type { ServiceCtx } from "../services/context";
import { loadSettings } from "../services/settings";
import { loadTeam } from "../services/team";
import { TurnBudget } from "./budget";
import { createChatModel } from "./openrouter";
import { buildSystemPrompt } from "./prompt";
import { createProviderModel } from "./providers";
import { createChartTools } from "./tools/chart";
import { createDbTools } from "./tools/db";
import { createGoogleTools } from "./tools/google";
import { createWriteTools } from "./tools/write";

/** Batas langkah LLM per giliran (design.md, Anggaran per giliran). */
export const MAX_STEPS = 8;

export const UPSTREAM_ERROR_TEXT =
  "AI sedang tidak bisa dihubungi. Coba lagi sebentar lagi.";

/** Dependensi yang bisa diganti test (model tiruan). */
export type ChatDeps = {
  /** Model OpenRouter bawaan (tanpa provider aktif di menu API). */
  createModel: (
    env: Env,
    modelId: string,
    settings: Pick<SettingsView, "ai_zdr_only">,
  ) => LanguageModel;
  /** Model dari provider aktif di menu API. */
  createProviderModel?: (provider: ActiveAiProvider) => LanguageModel;
};

const defaultDeps: ChatDeps = {
  createModel: createChatModel,
  createProviderModel,
};

export type ChatInput = {
  /** Konteks service milik actor. `source` akan diubah menjadi "ai" untuk tool. */
  ctx: ServiceCtx;
  env: Env;
  requestId?: string;
  body: ChatRequest;
  /** `c.executionCtx.waitUntil`. */
  waitUntil: (promise: Promise<unknown>) => void;
  deps?: ChatDeps;
};

type OpenRouterStepMetadata = {
  openrouter?: { usage?: { cost?: unknown } };
};

function costOf(metadata: unknown): number {
  const cost = (metadata as OpenRouterStepMetadata | undefined)?.openrouter
    ?.usage?.cost;
  return typeof cost === "number" && Number.isFinite(cost) ? cost : 0;
}

export async function handleChat(input: ChatInput): Promise<Response> {
  const { ctx, env, body } = input;
  const deps = input.deps ?? defaultDeps;

  const settings = await loadSettings(ctx.db);
  // Provider aktif di menu API menggantikan OpenRouter bawaan.
  const provider = await loadActiveProvider(ctx.db, env.AI_PROVIDER_SECRET);
  if (!provider && !settings.ai_model) {
    throw new AppError(
      "conflict",
      "Model AI belum dipilih. Admin perlu memilihnya di Settings > AI atau mengaktifkan provider di menu API.",
    );
  }
  const modelId = provider
    ? `${provider.kind}:${provider.model}`
    : (settings.ai_model ?? "");
  const model = provider
    ? (deps.createProviderModel ?? createProviderModel)(provider)
    : deps.createModel(env, settings.ai_model ?? "", settings);

  // Keputusan approval bukan pesan user: tidak dihitung ke batas harian dan
  // tidak membuat pesan baru. Keputusan disimpan dulu (K12-4).
  const approvalTurn = "approvals" in body;
  if ("approvals" in body) {
    await applyApprovalDecisions(ctx, body.thread_id, body.approvals);
  } else {
    const used = await countUserMessagesToday(ctx);
    if (used >= settings.ai_daily_limit) {
      throw new AppError(
        "rate_limited",
        `Batas harian AI (${settings.ai_daily_limit} pesan) sudah tercapai. Coba lagi besok.`,
      );
    }

    await ensureThread(ctx, body.thread_id, body.message);
    await saveUserMessage(ctx, body.thread_id, body.message);
  }

  const [history, team] = await Promise.all([
    loadRecentMessages(ctx, body.thread_id),
    loadTeam(ctx),
  ]);

  // Tool membaca lewat service yang sama dengan dashboard, ditandai "ai".
  // `ctx.tenants` ikut terbawa, jadi Pilihan_Tenant tool sama dengan saat
  // giliran dimulai (pada giliran approval: pilihan request approval, Req 4.9).
  // AI tidak pernah mengirim Tenant sebagai input tool.
  const toolCtx: ServiceCtx = { ...ctx, source: "ai" };
  // Anggaran Google dan query D1 per giliran (design.md, Anggaran per giliran).
  const budget = new TurnBudget();
  const tools = {
    ...createDbTools(toolCtx, team, { requestId: input.requestId, budget }),
    ...createGoogleTools({
      ctx: toolCtx,
      env,
      team,
      budget,
      requestId: input.requestId,
    }),
    ...createWriteTools(toolCtx, { requestId: input.requestId, budget }),
    ...createChartTools({ requestId: input.requestId }),
  };

  const result = streamText({
    model,
    system: buildSystemPrompt({
      actor: ctx.actor,
      today: todayJakarta(ctx.now),
      team,
      tenants: ctx.tenants,
    }),
    messages: await convertToModelMessages(history as UIMessage[], {
      tools,
      ignoreIncompleteToolCalls: true,
    }),
    tools,
    stopWhen: stepCountIs(MAX_STEPS),
    toolApproval: { add_stage: "user-approval" },
  });

  // Pastikan stream dibaca sampai habis walaupun client putus, supaya onEnd
  // tetap jalan dan hasil tersimpan.
  input.waitUntil(
    Promise.resolve(result.consumeStream()).catch(() => undefined),
  );

  return result.toUIMessageStreamResponse({
    originalMessages: history,
    // Id pesan baru dibuat server. Baris `chat_messages` memakai id yang sama
    // dengan yang dikirim ke client (K12-5).
    generateMessageId: () => crypto.randomUUID(),
    onError: () => UPSTREAM_ERROR_TEXT,
    onEnd: async ({ responseMessage, outcome }) => {
      const [usage, steps] = await Promise.allSettled([
        result.totalUsage,
        result.steps,
      ]);
      const totals = usage.status === "fulfilled" ? usage.value : null;
      const cost =
        steps.status === "fulfilled"
          ? steps.value.reduce(
              (sum, step) => sum + costOf(step.providerMetadata),
              0,
            )
          : 0;
      // Giliran approval melanjutkan pesan assistant yang sudah tersimpan, jadi
      // hasil tool tetap disimpan walaupun outcome gagal (selama part tidak kosong).
      const saving = saveAssistantAndUsage(
        ctx,
        body.thread_id,
        approvalTurn || outcome.status !== "failed" ? responseMessage : null,
        {
          model: modelId,
          inputTokens: totals?.inputTokens ?? 0,
          outputTokens: totals?.outputTokens ?? 0,
          costUsd: cost,
        },
        { isContinuation: approvalTurn },
      ).catch(() => {
        console.log(
          JSON.stringify({
            level: "error",
            event: "chat_save_failed",
            requestId: input.requestId ?? "unknown",
          }),
        );
      });
      input.waitUntil(saving);
      await saving;
    },
  });
}
