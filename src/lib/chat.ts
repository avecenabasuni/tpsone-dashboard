import { queryOptions } from "@tanstack/react-query";
import type { UIMessage } from "ai";
import { api } from "./api";
import { ApiError, unwrap } from "./api-error";
import { queryKeys } from "./query-keys";

/** Daftar thread chat milik pengguna (maks 50, terbaru dulu). */
export const chatThreadsQueryOptions = queryOptions({
  queryKey: queryKeys.chat.threads,
  queryFn: () => unwrap(api.api.chat.threads.$get()),
});

export type ChatThreadDetail = {
  id: string;
  title: string;
  created_at: number;
  updated_at: number;
  messages: UIMessage[];
};

/** Detail thread beserta semua pesannya. */
export const chatThreadQueryOptions = (id: string) =>
  queryOptions({
    queryKey: queryKeys.chat.thread(id),
    // Tipe UIMessage hasil inferensi RPC terlalu dalam untuk TypeScript, jadi
    // bentuknya ditulis eksplisit (sama dengan ThreadDetail di chat-store).
    queryFn: async (): Promise<ChatThreadDetail> =>
      (await unwrap(
        api.api.chat.threads[":id"].$get({ param: { id } }),
      )) as unknown as ChatThreadDetail,
    staleTime: Number.POSITIVE_INFINITY,
  });

export function deleteChatThread(id: string) {
  return unwrap(api.api.chat.threads[":id"].$delete({ param: { id } }));
}

/**
 * Pesan error untuk pengguna dari error `useChat`. Respons non-2xx dari
 * `/api/chat` (409 model belum dipilih, 429 batas harian) dibawa transport
 * sebagai teks body JSON standar, jadi pesannya diambil dari `error.message`.
 */
export function chatErrorMessage(error: Error): string {
  if (error instanceof ApiError) return error.message;
  try {
    const body = JSON.parse(error.message) as {
      error?: { message?: unknown };
    };
    if (typeof body.error?.message === "string") return body.error.message;
  } catch {
    // Bukan JSON: pesan error stream atau error jaringan.
  }
  return (
    error.message || "AI sedang tidak bisa dihubungi. Coba lagi sebentar lagi."
  );
}
