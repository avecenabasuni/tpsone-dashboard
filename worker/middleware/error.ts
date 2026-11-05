import { DrizzleQueryError } from "drizzle-orm/errors";
import type { Context } from "hono";
import { HTTPException } from "hono/http-exception";
import { ZodError } from "zod";
import { AppError, type AppErrorCode } from "../errors";

type ErrorBody = {
  error: {
    code: string;
    message: string;
    fields?: Record<string, string>;
    requestId: string;
  };
};

function zodFields(err: ZodError): Record<string, string> {
  const fields: Record<string, string> = {};
  for (const issue of err.issues) {
    const key = issue.path.join(".") || "_";
    if (!(key in fields)) {
      fields[key] = issue.message;
    }
  }
  return fields;
}

// Pesan default untuk error yang berasal dari middleware Hono (bukan AppError).
const HTTP_ERROR_BY_STATUS: Record<number, [AppErrorCode, string]> = {
  400: ["validation", "Permintaan tidak valid"],
  401: ["unauthorized", "Silakan masuk terlebih dahulu."],
  403: ["forbidden", "Permintaan ditolak"],
  404: ["not_found", "Data tidak ditemukan"],
  409: ["conflict", "Terjadi konflik data"],
  429: ["rate_limited", "Terlalu banyak permintaan"],
};

/**
 * Pesan error untuk log. `DrizzleQueryError` menaruh SQL dan parameter query
 * (bisa berisi teks chat atau data pengguna) di `message`, jadi yang dicatat
 * hanya pesan penyebabnya dari D1.
 */
function logMessage(err: Error): string {
  if (err instanceof DrizzleQueryError) {
    const cause = err.cause instanceof Error ? err.cause.message : "unknown";
    return `${err.name}: ${cause}`;
  }
  return err.message;
}

/**
 * Memetakan error ke format standar. `AppError` dan `ZodError` menjadi respons
 * yang terstruktur; error lain dicatat dengan request id dan dibalas 500 tanpa
 * membocorkan detail internal.
 */
export function onError(err: Error, c: Context): Response {
  const requestId = (c.get("requestId") as string | undefined) ?? "unknown";

  // `HTTPException` dilempar middleware Hono, misalnya `csrf()` (403). Status
  // yang dikenal dipetakan ke format standar; sisanya diperlakukan sebagai 500.
  if (err instanceof HTTPException) {
    const mapped = HTTP_ERROR_BY_STATUS[err.status];
    if (mapped) {
      return onError(new AppError(mapped[0], mapped[1]), c);
    }
  }

  if (err instanceof AppError) {
    const body: ErrorBody = {
      error: {
        code: err.code,
        message: err.message,
        ...(err.fields ? { fields: err.fields } : {}),
        requestId,
      },
    };
    return c.json(body, err.status);
  }

  if (err instanceof ZodError) {
    const body: ErrorBody = {
      error: {
        code: "validation",
        message: "Input tidak valid",
        fields: zodFields(err),
        requestId,
      },
    };
    return c.json(body, 400);
  }

  console.log(
    JSON.stringify({
      level: "error",
      requestId,
      path: c.req.path,
      method: c.req.method,
      message: logMessage(err),
    }),
  );

  const body: ErrorBody = {
    error: {
      code: "internal",
      message: "Terjadi kesalahan internal",
      requestId,
    },
  };
  return c.json(body, 500);
}

/** 404 untuk route `/api/*` yang tidak ada, dalam format standar. */
export function onNotFound(c: Context): Response {
  return onError(new AppError("not_found", "Endpoint tidak ditemukan"), c);
}
