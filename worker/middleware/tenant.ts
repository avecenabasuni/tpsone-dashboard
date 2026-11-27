import type { Context } from "hono";
import { createMiddleware } from "hono/factory";
import type { AppEnv } from "../app-env";
import { AppError } from "../errors";

function assertTenantAccess(c: Context<AppEnv>): void {
  if (c.var.tenants.access.length === 0) {
    throw new AppError("forbidden", "Anda belum terdaftar di tim mana pun.");
  }
}

/**
 * Rute data wajib punya Tenant_Akses (Req 9.6). Dipasang sesudah `withSession`.
 * Personnel aktif tanpa Tenant_Akses dibalas 403, tetapi tetap bisa membuka
 * `/api/me` dan `/api/google/*` (rute itu tidak memakai middleware ini).
 */
export const requireTenantAccess = createMiddleware<AppEnv>(async (c, next) => {
  assertTenantAccess(c);
  await next();
});

/**
 * Untuk rute admin (`/api/personnel`, `/api/settings`, `/api/divisions`):
 * Admin_Global tetap boleh masuk walaupun tidak ada Tenant aktif, supaya bisa
 * memulihkan keadaan. Personnel lain tanpa Tenant_Akses tetap 403. Izin per
 * aksi tetap diperiksa service lewat `policy.ts`.
 */
export const requireTenantAccessOrAdmin = createMiddleware<AppEnv>(
  async (c, next) => {
    if (!c.var.actor.isAdmin) assertTenantAccess(c);
    await next();
  },
);

/**
 * Untuk `/api/suggestions`: kirim saran butuh Tenant_Akses (Req 14.1), sedangkan
 * daftar dan ubah status saran (khusus Admin_Global) tetap terbuka untuk
 * Admin_Global tanpa Tenant aktif.
 */
export const requireTenantAccessForSuggestions = createMiddleware<AppEnv>(
  async (c, next) => {
    if (!c.var.actor.isAdmin || c.req.method === "POST") assertTenantAccess(c);
    await next();
  },
);
