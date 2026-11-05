// Penyimpanan thread dan pesan chat AI.
//
// Chat bukan data bisnis, jadi tidak ditulis ke `audit_log`. Hanya pemilik
// thread yang boleh mengakses (`canAccessThread`).
import type { UIMessage } from "ai";
import { and, asc, desc, eq, gte, lt, sql } from "drizzle-orm";
import { addDays, jakartaDayStartMs, todayJakarta } from "../../shared/dates";
import type { ChatApprovalTurn } from "../../shared/schemas/chat";
import { schema } from "../db/client";
import { AppError } from "../errors";
import { canAccessThread } from "../policy";
import type { ServiceCtx } from "./context";

const { chatThreads, chatMessages, aiUsage } = schema;

export const HISTORY_LIMIT = 20;
export const THREAD_LIST_LIMIT = 50;
const TITLE_MAX_CHARS = 60;

export const STALE_APPROVAL_MESSAGE = "Usulan ini sudah tidak berlaku.";

/** Bentuk minimal part tool AI SDK yang dipakai alur approval. */
type ToolPartLike = {
  type: string;
  state?: string;
  approval?: {
    id: string;
    approved?: boolean;
    reason?: string;
    isAutomatic?: boolean;
  };
};

/** Usulan yang masih menunggu keputusan user (bukan hasil otomatis). */
function isPendingApproval(part: ToolPartLike): boolean {
  return (
    part.type.startsWith("tool-") &&
    part.state === "approval-requested" &&
    part.approval !== undefined &&
    !part.approval.isAutomatic
  );
}

export type ThreadSummary = {
  id: string;
  title: string;
  created_at: number;
  updated_at: number;
};

export type ThreadDetail = ThreadSummary & { messages: UIMessage[] };

function textOf(message: Pick<UIMessage, "parts">): string {
  return message.parts
    .map((part) => (part.type === "text" ? part.text : ""))
    .join("")
    .trim();
}

function parseParts(json: string): UIMessage["parts"] {
  try {
    const parsed: unknown = JSON.parse(json);
    return Array.isArray(parsed) ? (parsed as UIMessage["parts"]) : [];
  } catch {
    return [];
  }
}

async function findThread(ctx: ServiceCtx, id: string) {
  const [row] = await ctx.db
    .select()
    .from(chatThreads)
    .where(eq(chatThreads.id, id))
    .limit(1);
  return row ?? null;
}

/** Ambil thread milik actor. 404 jika tidak ada, 403 jika milik orang lain. */
async function requireOwnThread(ctx: ServiceCtx, id: string) {
  const thread = await findThread(ctx, id);
  if (!thread) throw new AppError("not_found", "Thread tidak ditemukan.");
  if (!canAccessThread(ctx.actor, thread)) {
    throw new AppError("forbidden", "Thread ini bukan milik Anda.");
  }
  return thread;
}

/**
 * Pastikan thread ada. Thread baru dibuat dengan pemilik actor dan judul dari
 * 60 karakter pertama teks pesan. Thread milik orang lain → 403.
 */
export async function ensureThread(
  ctx: ServiceCtx,
  threadId: string,
  firstMessage: Pick<UIMessage, "parts">,
): Promise<void> {
  const existing = await findThread(ctx, threadId);
  if (existing) {
    if (!canAccessThread(ctx.actor, existing)) {
      throw new AppError("forbidden", "Thread ini bukan milik Anda.");
    }
    return;
  }
  const title = textOf(firstMessage).slice(0, TITLE_MAX_CHARS) || "Chat baru";
  await ctx.db
    .insert(chatThreads)
    .values({
      id: threadId,
      personnelId: ctx.actor.personnelId,
      title,
      createdAt: ctx.now,
      updatedAt: ctx.now,
    })
    .onConflictDoNothing();
  // Jika ada permintaan bersamaan yang membuat thread lebih dulu, cek pemilik.
  await requireOwnThread(ctx, threadId);
}

/**
 * Simpan pesan user dan perbarui `updated_at` thread dalam satu batch.
 * Jika pesan terakhir di thread adalah pesan user yang identik (pengiriman
 * ulang setelah error), pesan tidak disimpan dua kali.
 */
export async function saveUserMessage(
  ctx: ServiceCtx,
  threadId: string,
  message: Pick<UIMessage, "parts">,
): Promise<void> {
  const partsJson = JSON.stringify(message.parts);
  const [last] = await ctx.db
    .select({ role: chatMessages.role, partsJson: chatMessages.partsJson })
    .from(chatMessages)
    .where(eq(chatMessages.threadId, threadId))
    .orderBy(desc(chatMessages.createdAt), desc(sql`rowid`))
    .limit(1);
  if (last?.role === "user" && last.partsJson === partsJson) return;

  await ctx.db.batch([
    ctx.db.insert(chatMessages).values({
      id: crypto.randomUUID(),
      threadId,
      role: "user",
      partsJson,
      createdAt: ctx.now,
    }),
    ctx.db
      .update(chatThreads)
      .set({ updatedAt: ctx.now })
      .where(eq(chatThreads.id, threadId)),
  ]);
}

/**
 * Catat keputusan user atas usulan tool di pesan assistant terakhir (K12-4).
 * Keputusan ditulis ke `parts_json` sebelum streaming dimulai. Jika dua
 * permintaan bersamaan mengubah pesan yang sama, update kedua gagal dan
 * dibalas 409.
 */
export async function applyApprovalDecisions(
  ctx: ServiceCtx,
  threadId: string,
  approvals: ChatApprovalTurn["approvals"],
): Promise<void> {
  await requireOwnThread(ctx, threadId);
  const [last] = await ctx.db
    .select({
      id: chatMessages.id,
      role: chatMessages.role,
      partsJson: chatMessages.partsJson,
    })
    .from(chatMessages)
    .where(eq(chatMessages.threadId, threadId))
    .orderBy(desc(chatMessages.createdAt), desc(sql`rowid`))
    .limit(1);
  if (last?.role !== "assistant") {
    throw new AppError("conflict", STALE_APPROVAL_MESSAGE);
  }

  const parts = parseParts(last.partsJson) as unknown as ToolPartLike[];
  const pending = parts.filter(isPendingApproval);
  const ids = approvals.map((a) => a.approval_id);

  if (new Set(ids).size !== ids.length) {
    throw new AppError("validation", "Input tidak valid", {
      approvals: "Approval ganda.",
    });
  }
  const pendingIds = new Set(pending.map((p) => p.approval?.id));
  if (ids.some((id) => !pendingIds.has(id))) {
    throw new AppError("conflict", STALE_APPROVAL_MESSAGE);
  }
  if (pending.length !== approvals.length) {
    throw new AppError("validation", "Input tidak valid", {
      approvals: "Semua usulan di pesan terakhir harus dijawab.",
    });
  }

  const decisions = new Map(approvals.map((a) => [a.approval_id, a]));
  const updated = parts.map((part) => {
    const decision = part.approval
      ? decisions.get(part.approval.id)
      : undefined;
    if (!decision || !isPendingApproval(part) || !part.approval) return part;
    return {
      ...part,
      state: "approval-responded",
      approval: {
        ...part.approval,
        approved: decision.approved,
        ...(decision.reason ? { reason: decision.reason } : {}),
      },
    };
  });

  const [messageRows] = await ctx.db.batch([
    ctx.db
      .update(chatMessages)
      .set({ partsJson: JSON.stringify(updated) })
      .where(
        and(
          eq(chatMessages.id, last.id),
          eq(chatMessages.partsJson, last.partsJson),
        ),
      )
      .returning({ id: chatMessages.id }),
    ctx.db
      .update(chatThreads)
      .set({ updatedAt: ctx.now })
      .where(eq(chatThreads.id, threadId)),
  ]);
  if (!messageRows || messageRows.length === 0) {
    throw new AppError("conflict", STALE_APPROVAL_MESSAGE);
  }
}

/**
 * Riwayat terbaru (maks 20), urut dari yang paling lama. Pesan assistant di
 * awal potongan dibuang, supaya riwayat selalu diawali pesan user (sebagian
 * provider menolak percakapan yang dimulai assistant atau tool call).
 */
export async function loadRecentMessages(
  ctx: ServiceCtx,
  threadId: string,
): Promise<UIMessage[]> {
  const rows = await ctx.db
    .select()
    .from(chatMessages)
    .where(eq(chatMessages.threadId, threadId))
    .orderBy(desc(chatMessages.createdAt), desc(sql`rowid`))
    .limit(HISTORY_LIMIT);
  const ordered = rows.reverse();
  const firstUser = ordered.findIndex((row) => row.role === "user");
  return ordered.slice(Math.max(firstUser, 0)).map((row) => ({
    id: row.id,
    role: row.role,
    parts: parseParts(row.partsJson),
  }));
}

export type UsageInput = {
  model: string;
  inputTokens: number;
  outputTokens: number;
  costUsd: number;
};

/**
 * Simpan pesan assistant dan baris `ai_usage` dalam satu batch. Jika
 * `isContinuation`, pesan (yang sudah ada sejak keputusan approval) diperbarui
 * di tempatnya, bukan disisipkan lagi (K12-5).
 */
export async function saveAssistantAndUsage(
  ctx: ServiceCtx,
  threadId: string,
  message: Pick<UIMessage, "id" | "parts"> | null,
  usage: UsageInput,
  options: { isContinuation: boolean },
): Promise<void> {
  const writes = [];
  if (message && message.parts.length > 0) {
    const partsJson = JSON.stringify(message.parts);
    if (options.isContinuation) {
      writes.push(
        ctx.db
          .update(chatMessages)
          .set({ partsJson })
          .where(
            and(
              eq(chatMessages.id, message.id),
              eq(chatMessages.threadId, threadId),
            ),
          ),
      );
    } else {
      writes.push(
        ctx.db.insert(chatMessages).values({
          id: message.id,
          threadId,
          role: "assistant",
          partsJson,
          createdAt: ctx.now,
        }),
      );
    }
    writes.push(
      ctx.db
        .update(chatThreads)
        .set({ updatedAt: ctx.now })
        .where(eq(chatThreads.id, threadId)),
    );
  }
  writes.push(
    ctx.db.insert(aiUsage).values({
      id: crypto.randomUUID(),
      personnelId: ctx.actor.personnelId,
      threadId,
      model: usage.model,
      inputTokens: usage.inputTokens,
      outputTokens: usage.outputTokens,
      costUsd: usage.costUsd,
      at: ctx.now,
    }),
  );
  const [first, ...rest] = writes;
  if (first) await ctx.db.batch([first, ...rest]);
}

/** Jumlah pesan user actor pada hari bisnis (Asia/Jakarta) dari `ctx.now`. */
export async function countUserMessagesToday(ctx: ServiceCtx): Promise<number> {
  const today = todayJakarta(ctx.now);
  const start = jakartaDayStartMs(today);
  const end = jakartaDayStartMs(addDays(today, 1));
  const [row] = await ctx.db
    .select({ value: sql<number>`count(*)` })
    .from(chatMessages)
    .innerJoin(chatThreads, eq(chatThreads.id, chatMessages.threadId))
    .where(
      and(
        eq(chatThreads.personnelId, ctx.actor.personnelId),
        eq(chatMessages.role, "user"),
        gte(chatMessages.createdAt, start),
        lt(chatMessages.createdAt, end),
      ),
    );
  return Number(row?.value ?? 0);
}

export async function listThreads(ctx: ServiceCtx): Promise<ThreadSummary[]> {
  const rows = await ctx.db
    .select()
    .from(chatThreads)
    .where(eq(chatThreads.personnelId, ctx.actor.personnelId))
    .orderBy(desc(chatThreads.updatedAt), desc(chatThreads.id))
    .limit(THREAD_LIST_LIMIT);
  return rows.map((row) => ({
    id: row.id,
    title: row.title,
    created_at: row.createdAt,
    updated_at: row.updatedAt,
  }));
}

export async function getThread(
  ctx: ServiceCtx,
  id: string,
): Promise<ThreadDetail> {
  const thread = await requireOwnThread(ctx, id);
  const rows = await ctx.db
    .select()
    .from(chatMessages)
    .where(eq(chatMessages.threadId, id))
    .orderBy(asc(chatMessages.createdAt), asc(sql`rowid`));
  return {
    id: thread.id,
    title: thread.title,
    created_at: thread.createdAt,
    updated_at: thread.updatedAt,
    messages: rows.map((row) => ({
      id: row.id,
      role: row.role,
      parts: parseParts(row.partsJson),
    })),
  };
}

/** Hard delete thread dan pesannya dalam satu batch. */
export async function deleteThread(
  ctx: ServiceCtx,
  id: string,
): Promise<{ ok: true }> {
  await requireOwnThread(ctx, id);
  await ctx.db.batch([
    ctx.db.delete(chatMessages).where(eq(chatMessages.threadId, id)),
    ctx.db.delete(chatThreads).where(eq(chatThreads.id, id)),
  ]);
  return { ok: true };
}
