import type { z } from "zod";
import type { JsonResponse } from "./api-error";
import { tenantFetch } from "./tenant-selection";

type Method = "GET" | "POST" | "PATCH" | "PUT" | "DELETE";
type ParamNames<Path> = Path extends `${string}/:${infer Name}/${infer Rest}`
  ? Name | ParamNames<`/${Rest}`>
  : Path extends `${string}/:${infer Name}`
    ? Name
    : never;

// Di URL semua nilai dikirim sebagai teks, termasuk angka hasil z.coerce.
type Query<T> = { [K in keyof T]: T[K] & string };
type Payload<M, Schema> = [Schema] extends [never]
  ? unknown
  : M extends "GET"
    ? { query: Query<z.input<Schema>> }
    : { json: z.input<Schema> };
type Params<Path> = [ParamNames<Path>] extends [never]
  ? unknown
  : { param: Record<ParamNames<Path>, string> };

type RequestData = {
  param?: Record<string, string>;
  query?: Record<string, string | undefined>;
  json?: unknown;
};
type Options = { headers?: HeadersInit };
type Endpoint<Input, Output> = (
  ...args: unknown extends Input
    ? []
    : [input: Extract<Input, RequestData>, options?: Options]
) => Promise<JsonResponse<Output>>;

/**
 * Kontrak per endpoint mengikuti nama parameter di path dan input schema
 * sebelum validasi. Respons asli dipertahankan untuk unwrap dan cek 401 /me.
 */
export function endpoint<M extends Method, Path extends `/${string}`>(
  method: M,
  path: Path,
) {
  return <Output, Schema extends z.ZodType = never>(): Endpoint<
    Params<Path> & Payload<M, Schema>,
    Output
  > =>
    (input: RequestData = {}, options?: Options) => {
      const route = path.replace(/:(\w+)/g, (_, key: string) => {
        const value = input.param?.[key];
        if (!value || value === "." || value === "..") {
          throw new Error(`Parameter URL tidak valid: ${key}`);
        }
        return encodeURIComponent(value);
      });

      const query = new URLSearchParams();
      for (const [key, value] of Object.entries(input.query ?? {})) {
        if (value !== undefined) query.set(key, value);
      }
      const headers = new Headers(options?.headers);
      const body = JSON.stringify(input.json);
      if (body !== undefined) headers.set("Content-Type", "application/json");
      return tenantFetch(`/api${route}${query.size ? `?${query}` : ""}`, {
        method,
        headers,
        body,
      });
    };
}
