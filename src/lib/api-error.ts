import { toast } from "sonner";

/**
 * Error dari API dalam format standar
 * `{ error: { code, message, fields?, requestId } }`.
 */
export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly fields?: Record<string, string>;
  readonly requestId?: string;

  constructor(
    status: number,
    code: string,
    message: string,
    fields?: Record<string, string>,
    requestId?: string,
  ) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
    this.fields = fields;
    this.requestId = requestId;
  }
}

type ErrorBody = {
  error?: {
    code?: string;
    message?: string;
    fields?: Record<string, string>;
    requestId?: string;
  };
};

export type JsonResponse<T> = {
  ok: boolean;
  status: number;
  json: () => Promise<T>;
};

/**
 * Membaca body JSON respons API. Respons non-2xx dilempar sebagai
 * `ApiError` dengan pesan dari server.
 */
export async function unwrap<T>(
  response: JsonResponse<T> | Promise<JsonResponse<T>>,
): Promise<T> {
  const res = await response;
  if (res.ok) {
    return res.json();
  }
  let body: ErrorBody = {};
  try {
    body = (await res.json()) as ErrorBody;
  } catch {
    // Body bukan JSON. Pakai pesan umum.
  }
  throw new ApiError(
    res.status,
    body.error?.code ?? "internal",
    body.error?.message ?? "Terjadi kesalahan. Silakan coba lagi.",
    body.error?.fields,
    body.error?.requestId,
  );
}

/** Pesan yang ditampilkan ke pengguna, termasuk pesan field pertama jika ada. */
export function errorMessage(error: unknown): string {
  if (error instanceof ApiError) {
    const firstField = error.fields ? Object.values(error.fields)[0] : null;
    if (error.code === "validation" && firstField) {
      return firstField;
    }
    return error.message;
  }
  if (error instanceof Error) {
    return error.message;
  }
  return "Terjadi kesalahan. Silakan coba lagi.";
}

/**
 * Pesan toast untuk error mutation. 403, 502, dan 5xx memakai teks tetap.
 * Status lain (termasuk 4xx dan error non-ApiError seperti jaringan) memakai
 * pesan dari server lewat `errorMessage`. 400 tetap ditampilkan per field di
 * form, jadi di toast hanya dipakai sebagai cadangan.
 */
export function apiErrorToastMessage(error: unknown): string {
  if (error instanceof ApiError) {
    if (error.status === 403) return "Anda tidak punya akses untuk aksi ini";
    if (error.status === 502) {
      return "Layanan luar sedang bermasalah. Coba lagi sebentar lagi.";
    }
    if (error.status >= 500) {
      return `Terjadi kesalahan. Kode: ${error.requestId ?? "tidak tersedia"}`;
    }
  }
  return errorMessage(error);
}

/** Toast Sonner seragam untuk error mutation (lihat `apiErrorToastMessage`). */
export function toastApiError(error: unknown): void {
  toast.error(apiErrorToastMessage(error));
}
