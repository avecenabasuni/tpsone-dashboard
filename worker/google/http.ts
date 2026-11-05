// Klien HTTP tipis untuk Google REST API. Respons divalidasi dengan zod.
import type { z } from "zod";

export type GoogleApiErrorKind =
  | "unauthorized"
  | "forbidden"
  | "not_found"
  | "rate_limited"
  | "invalid_response"
  | "calendar_not_shared"
  | "upstream";

export class GoogleApiError extends Error {
  readonly kind: GoogleApiErrorKind;
  readonly status: number;

  constructor(kind: GoogleApiErrorKind, status: number, message?: string) {
    super(message ?? `Google API error: ${kind}`);
    this.name = "GoogleApiError";
    this.kind = kind;
    this.status = status;
  }
}

function kindForStatus(status: number): GoogleApiErrorKind {
  switch (status) {
    case 401:
      return "unauthorized";
    case 403:
      return "forbidden";
    case 404:
      return "not_found";
    case 429:
      return "rate_limited";
    default:
      return "upstream";
  }
}

export async function googleGet<T>(
  accessToken: string,
  url: string,
  schema: z.ZodType<T>,
  fetchFn: typeof fetch = fetch,
): Promise<T> {
  const response = await fetchFn(url, {
    headers: {
      authorization: `Bearer ${accessToken}`,
      accept: "application/json",
    },
  });
  if (!response.ok) {
    // Isi respons tidak dicatat atau dilempar: bisa memuat data pengguna.
    await response.body?.cancel().catch(() => undefined);
    throw new GoogleApiError(kindForStatus(response.status), response.status);
  }
  let json: unknown;
  try {
    json = await response.json();
  } catch {
    throw new GoogleApiError("invalid_response", response.status);
  }
  const parsed = schema.safeParse(json);
  if (!parsed.success) {
    throw new GoogleApiError("invalid_response", response.status);
  }
  return parsed.data;
}
