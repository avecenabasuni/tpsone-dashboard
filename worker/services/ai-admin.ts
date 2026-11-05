// Service admin AI: daftar model OpenRouter dan ringkasan biaya.
import { and, eq, gte, lt, sql } from "drizzle-orm";
import {
  addDays,
  jakartaDayStartMs,
  startOfMonth,
  todayJakarta,
} from "../../shared/dates";
import { type AiModelOption, fetchAiModels } from "../ai/openrouter";
import { schema } from "../db/client";
import { AppError } from "../errors";
import { canManageSettings } from "../policy";
import type { ServiceCtx } from "./context";

function assertAdmin(ctx: ServiceCtx): void {
  if (!canManageSettings(ctx.actor)) {
    throw new AppError("forbidden", "Hanya admin yang dapat mengelola AI.");
  }
}

export async function listAiModels(
  ctx: ServiceCtx,
  fetchFn: typeof fetch = fetch,
): Promise<AiModelOption[]> {
  assertAdmin(ctx);
  try {
    return await fetchAiModels(fetchFn);
  } catch {
    throw new AppError(
      "upstream_error",
      "Daftar model OpenRouter tidak bisa dimuat. Coba lagi sebentar lagi.",
    );
  }
}

export type AiUsageRow = {
  personnel_id: string;
  full_name: string;
  turns: number;
  input_tokens: number;
  output_tokens: number;
  cost_usd: number;
};

export type AiUsageSummary = {
  month: string;
  rows: AiUsageRow[];
  total: Omit<AiUsageRow, "personnel_id" | "full_name">;
};

/** Ringkasan pemakaian AI per orang untuk satu bulan (Asia/Jakarta). */
export async function aiUsageSummary(
  ctx: ServiceCtx,
  month?: string,
): Promise<AiUsageSummary> {
  assertAdmin(ctx);
  const target = month ?? todayJakarta(ctx.now).slice(0, 7);
  const first = `${target}-01`;
  const nextFirst = startOfMonth(addDays(first, 31));
  const { aiUsage, personnel } = schema;

  const rows = await ctx.db
    .select({
      personnelId: aiUsage.personnelId,
      fullName: personnel.fullName,
      turns: sql<number>`count(*)`,
      inputTokens: sql<number>`coalesce(sum(${aiUsage.inputTokens}), 0)`,
      outputTokens: sql<number>`coalesce(sum(${aiUsage.outputTokens}), 0)`,
      costUsd: sql<number>`coalesce(sum(${aiUsage.costUsd}), 0)`,
    })
    .from(aiUsage)
    .innerJoin(personnel, eq(personnel.id, aiUsage.personnelId))
    .where(
      and(
        gte(aiUsage.at, jakartaDayStartMs(first)),
        lt(aiUsage.at, jakartaDayStartMs(nextFirst)),
      ),
    )
    .groupBy(aiUsage.personnelId, personnel.fullName)
    .orderBy(sql`sum(${aiUsage.costUsd}) desc`, personnel.fullName);

  const mapped: AiUsageRow[] = rows.map((row) => ({
    personnel_id: row.personnelId,
    full_name: row.fullName,
    turns: Number(row.turns),
    input_tokens: Number(row.inputTokens),
    output_tokens: Number(row.outputTokens),
    cost_usd: Number(row.costUsd),
  }));

  return {
    month: target,
    rows: mapped,
    total: mapped.reduce(
      (acc, row) => ({
        turns: acc.turns + row.turns,
        input_tokens: acc.input_tokens + row.input_tokens,
        output_tokens: acc.output_tokens + row.output_tokens,
        cost_usd: acc.cost_usd + row.cost_usd,
      }),
      { turns: 0, input_tokens: 0, output_tokens: 0, cost_usd: 0 },
    ),
  };
}
