// Komentar deal dengan mention. Mention ditulis sebagai token `@{personnel_id}`
// di isi komentar; client menampilkan nama, server memvalidasi ID-nya.
import { z } from "zod";

export const COMMENT_MAX = 2000;
export const MAX_MENTIONS = 10;
/** Token mention di isi komentar. */
export const MENTION_TOKEN = /@\{([A-Za-z0-9_-]{1,64})\}/g;
const FORMAT_CHARS = /[\p{Cf}\u2028\u2029]/u;

/** Teks biasa: tanpa karakter kontrol (kecuali baris baru dan tab) atau format tersembunyi. */
export function isCommentText(text: string): boolean {
  for (const char of text) {
    const code = char.codePointAt(0) ?? 0;
    const allowed = code === 9 || code === 10 || code === 13;
    if ((code < 32 || code === 127) && !allowed) return false;
  }
  return !FORMAT_CHARS.test(text);
}

const body = z
  .string()
  .trim()
  .min(1, { error: "Komentar tidak boleh kosong." })
  .max(COMMENT_MAX, { error: `Komentar maksimal ${COMMENT_MAX} karakter.` })
  .refine(isCommentText, {
    error: "Komentar berisi karakter yang tidak didukung.",
  });

export const projectCommentCreateSchema = z.object({ body });
export const projectCommentUpdateSchema = z.object({ body });
export const projectCommentParamSchema = z.object({
  id: z.string().min(1).max(64),
  commentId: z.string().min(1).max(64),
});

export type ProjectCommentInput = z.infer<typeof projectCommentCreateSchema>;

/** ID personnel unik yang disebut di isi komentar, sesuai urutan muncul. */
export function mentionIds(text: string): string[] {
  const ids: string[] = [];
  for (const match of text.matchAll(MENTION_TOKEN)) {
    const id = match[1];
    if (id && !ids.includes(id)) ids.push(id);
  }
  return ids;
}
