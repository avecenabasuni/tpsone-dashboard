// Schema zod chat AI. Agnostik runtime.
import { z } from "zod";

/** Panjang total teks pesan user. */
export const CHAT_MESSAGE_MAX_CHARS = 4000;

/**
 * Body giliran user. Client hanya mengirim pesan user terakhir (berisi bagian
 * teks) dan id thread. Riwayat dimuat server dari database.
 */
export const chatUserTurnSchema = z
  .object({
    thread_id: z.uuid({ error: "thread_id harus UUID." }),
    message: z.object({
      id: z.string().min(1).max(100),
      role: z.literal("user", { error: "Pesan harus berperan user." }),
      parts: z
        .array(
          z.object({
            type: z.literal("text"),
            text: z.string(),
          }),
        )
        .min(1, { error: "Pesan tidak boleh kosong." }),
    }),
  })
  .refine(
    (value) => {
      const total = value.message.parts.reduce((n, p) => n + p.text.length, 0);
      return total > 0 && total <= CHAT_MESSAGE_MAX_CHARS;
    },
    {
      path: ["message"],
      error: `Pesan harus berisi 1 sampai ${CHAT_MESSAGE_MAX_CHARS} karakter.`,
    },
  );

/**
 * Body keputusan approval usulan tool (K12-3). Client mengirim keputusan saja.
 * Input tool tidak dikirim client, karena server memuatnya dari database.
 */
export const chatApprovalTurnSchema = z.object({
  thread_id: z.uuid({ error: "thread_id harus UUID." }),
  approvals: z
    .array(
      z.object({
        approval_id: z.string().min(1).max(200),
        approved: z.boolean(),
        reason: z.string().trim().max(200).optional(),
      }),
    )
    .min(1)
    .max(4),
});

/** Body `POST /api/chat`: giliran user atau keputusan approval. */
export const chatRequestSchema = z.union([
  chatUserTurnSchema,
  chatApprovalTurnSchema,
]);

export type ChatUserTurn = z.output<typeof chatUserTurnSchema>;
export type ChatApprovalTurn = z.output<typeof chatApprovalTurnSchema>;
export type ChatRequest = ChatUserTurn | ChatApprovalTurn;

/** Param `:id` pada route thread. */
export const threadIdParamSchema = z.object({
  id: z.uuid({ error: "ID thread tidak valid." }),
});

/** Query `GET /api/settings/ai-usage`. */
export const aiUsageQuerySchema = z.object({
  month: z
    .string()
    .regex(/^\d{4}-(0[1-9]|1[0-2])$/, { error: "month harus YYYY-MM." })
    .optional(),
});
