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

type JsonResponse<T> = {
  ok: boolean;
  status: number;
  json: () => Promise<T>;
};

/**
 * Membaca body JSON respons Hono RPC. Respons non-2xx dilempar sebagai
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

/** Toast Sonner untuk error API atau error lain. */
export function toastError(error: unknown): void {
  toast.error(errorMessage(error));
}
