// Helper request ke Worker untuk test integrasi.
//
// Request yang mengubah data membawa header `origin` sama dengan origin URL
// request, sehingga lolos `csrf()` Hono. Body selalu JSON dengan
// `content-type: application/json`.
import { exports } from "cloudflare:workers";

export const ORIGIN = "https://example.com";

export type ApiOptions = {
  cookie?: string;
  body?: unknown;
  /** Header tambahan, contoh `{ "x-tenant-ids": "tnt_a" }`. */
  headers?: Record<string, string>;
};

/** Error standar yang dikembalikan API (design.md, "Format error standar"). */
export type ErrorBody = {
  error: {
    code: string;
    message: string;
    fields?: Record<string, string>;
    requestId: string;
  };
};

export function api(
  method: string,
  path: string,
  options: ApiOptions = {},
): Promise<Response> {
  const headers: Record<string, string> = {
    ...options.headers,
    origin: ORIGIN,
  };
  if (options.cookie) {
    headers.cookie = options.cookie;
  }
  const init: RequestInit = { method, headers };
  if (options.body !== undefined) {
    headers["content-type"] = "application/json";
    init.body = JSON.stringify(options.body);
  }
  return exports.default.fetch(`${ORIGIN}/api${path}`, init);
}

export async function readJson<T>(response: Response): Promise<T> {
  return (await response.json()) as T;
}
