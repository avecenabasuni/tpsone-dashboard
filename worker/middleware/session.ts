import { createMiddleware } from "hono/factory";
import { computeOrgReach, descendantsOf } from "../../shared/org";
import {
  TENANT_FORBIDDEN_MESSAGE,
  TENANT_HEADER_INVALID_MESSAGE,
} from "../../shared/schemas/tenant";
import { TENANT_HEADER } from "../../shared/tenant";
import type { Actor, OrgScope, TenantScope } from "../../shared/types";
import { getDb } from "../db/client";
import { AppError } from "../errors";
import { loadSessionData, type SessionData } from "../services/personnel-auth";
import {
  computeAccess,
  parseTenantHeader,
  resolveSelection,
} from "../tenant-selection";
import type { RequestIdVariables } from "./request-id";

/** Variabel Hono yang di-set `withSession`. */
export type SessionVariables = {
  actor: Actor;
  /** Tenant_Akses, Pilihan_Tenant, dan keanggotaan actor untuk request ini. */
  tenants: TenantScope;
  /** Jangkauan organisasi actor (RBAC hierarki). */
  org: OrgScope;
};

/**
 * Rute yang tidak membaca header `X-Tenant-Ids` (design.md multi-tenant,
 * "Resolusi Pilihan_Tenant"): `/api/me` dan turunannya. Client dengan pilihan
 * basi (misalnya Tenant baru diarsip) tetap bisa memulihkan diri tanpa 403.
 */
function ignoresTenantHeader(path: string): boolean {
  return path === "/api/me" || path.startsWith("/api/me/");
}

/**
 * Susun `TenantScope` dari data session. Header divalidasi jika ada: format
 * salah 400, Tenant di luar Tenant_Akses 403. Tanpa header, pilihan tersimpan
 * yang masih bisa diakses dipakai, atau semua Tenant_Akses jika kosong.
 */
function buildTenantScope(
  path: string,
  rawHeader: string | undefined,
  data: SessionData & { allTenants: boolean },
): TenantScope {
  const memberships = data.memberships.map((m) => ({
    tenantId: m.tenantId,
    isTenantAdmin: m.isTenantAdmin,
  }));
  const access = computeAccess({
    isAdmin: data.allTenants,
    tenants: data.activeTenants.map((t) => ({ ...t, status: "active" })),
    memberships: memberships.map((m) => ({
      tenantId: m.tenantId,
      active: true,
    })),
  });
  const header = ignoresTenantHeader(path)
    ? parseTenantHeader(undefined)
    : parseTenantHeader(rawHeader);
  const result = resolveSelection(header, data.storedSelection, access);
  if (!result.ok) {
    if (result.code === "validation") {
      throw new AppError("validation", TENANT_HEADER_INVALID_MESSAGE);
    }
    throw new AppError("forbidden", TENANT_FORBIDDEN_MESSAGE);
  }
  const divisions = Object.fromEntries(
    data.activeTenants.map((t) => [t.id, t.division]),
  );
  return { access, selected: result.selected, memberships, divisions };
}

/**
 * Mewajibkan session valid dan personnel aktif.
 *
 * Session dibaca lewat Better Auth (memakai cookie cache 5 menit), tetapi
 * `personnel` dimuat dari D1 di setiap request. Dengan begitu personnel yang
 * dinonaktifkan langsung ditolak (401) walaupun cookie session lamanya masih
 * berlaku. Hasilnya disimpan di `c.var.actor`.
 *
 * `./auth` diimpor dinamis supaya graf better-auth hanya dimuat pada request
 * yang butuh session (lihat catatan di `worker/index.ts`).
 */
export const withSession = createMiddleware<{
  Bindings: Env;
  Variables: RequestIdVariables & SessionVariables;
}>(async (c, next) => {
  // Tanpa header Cookie tidak mungkin ada session: tolak tanpa memuat dan
  // menginisialisasi Better Auth (hemat CPU untuk request anonim).
  if (!c.req.header("cookie")) {
    throw new AppError("unauthorized", "Silakan masuk terlebih dahulu.");
  }

  const { createAuth } = await import("../auth");
  const auth = createAuth(c.env);
  const session = await auth.api.getSession({ headers: c.req.raw.headers });

  if (!session) {
    throw new AppError("unauthorized", "Silakan masuk terlebih dahulu.");
  }

  const data = await loadSessionData(getDb(c.env), session.user.id);
  const person = data.person;

  if (!person) {
    throw new AppError("unauthorized", "Akun Anda belum terdaftar.");
  }
  if (!person.active) {
    throw new AppError("unauthorized", "Akun Anda dinonaktifkan.");
  }

  const isAdmin = person.role === "admin";
  c.set(
    "tenants",
    buildTenantScope(c.req.path, c.req.header(TENANT_HEADER), {
      // Admin dan GM boleh memilih semua Tenant aktif.
      allTenants: isAdmin || person.role === "gm",
      ...data,
    }),
  );

  c.set("org", {
    reach: computeOrgReach(person, data.orgNodes),
    subordinateIds: descendantsOf(person.id, data.orgNodes),
  });

  c.set("actor", {
    personnelId: person.id,
    userId: session.user.id,
    email: person.email,
    fullName: person.fullName,
    shortName: person.shortName,
    role: person.role,
    isAdmin,
  });

  await next();
});
