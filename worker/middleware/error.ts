import type { Context } from "hono";
import { ZodError } from "zod";
import { AppError } from "../errors";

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

/**
 * Memetakan error ke format standar. `AppError` dan `ZodError` menjadi respons
 * yang terstruktur; error lain dicatat dengan request id dan dibalas 500 tanpa
 * membocorkan detail internal.
 */
export function onError(err: Error, c: Context): Response {
  const requestId = (c.get("requestId") as string | undefined) ?? "unknown";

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
      message: err.message,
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
