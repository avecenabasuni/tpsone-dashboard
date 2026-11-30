import { hc } from "hono/client";
import type { AppType } from "../../worker/index";
import { tenantFetch } from "./tenant-selection";

/**
 * Hono RPC client. SPA dan Worker berada di origin yang sama, jadi base URL
 * cukup path relatif ("/"). Cookie session ikut terkirim otomatis, dan
 * `tenantFetch` menambah header `X-Tenant-Ids` (Pilihan_Tenant).
 */
export const api = hc<AppType>("/", { fetch: tenantFetch });
