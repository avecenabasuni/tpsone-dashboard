import { hc } from "hono/client";
import type { AppType } from "../../worker/index";

/**
 * Hono RPC client. SPA dan Worker berada di origin yang sama, jadi base URL
 * cukup path relatif ("/"). Cookie session ikut terkirim otomatis.
 */
export const api = hc<AppType>("/");
