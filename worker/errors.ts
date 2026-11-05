import type { ContentfulStatusCode } from "hono/utils/http-status";

/** Kode error aplikasi yang dipetakan ke status HTTP tertentu. */
export type AppErrorCode =
  | "validation"
  | "unauthorized"
  | "forbidden"
  | "not_found"
  | "conflict"
  | "rate_limited"
  | "google_reconnect_required"
  | "upstream_error"
  | "internal";

const STATUS_BY_CODE: Record<AppErrorCode, ContentfulStatusCode> = {
  validation: 400,
  unauthorized: 401,
  forbidden: 403,
  not_found: 404,
  conflict: 409,
  rate_limited: 429,
  google_reconnect_required: 409,
  upstream_error: 502,
  internal: 500,
};

/**
 * Error domain yang dilempar service dan route.
 * Error handler memetakannya ke format `{ error: { code, message, fields?, requestId } }`.
 */
export class AppError extends Error {
  readonly code: AppErrorCode;
  readonly status: ContentfulStatusCode;
  readonly fields?: Record<string, string>;

  constructor(
    code: AppErrorCode,
    message: string,
    fields?: Record<string, string>,
  ) {
    super(message);
    this.name = "AppError";
    this.code = code;
    this.status = STATUS_BY_CODE[code];
    this.fields = fields;
  }
}
