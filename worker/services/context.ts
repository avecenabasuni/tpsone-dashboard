// Konteks yang dibawa setiap service (design.md, "Kontrak service").
//
// Route dan tool AI membuat konteks lewat cara yang sama, sehingga policy,
// validasi, dan audit berjalan identik untuk keduanya.
//
// `now` berupa epoch ms (UTC). Service wajib membaca `ctx.now`, bukan
// `Date.now()`, supaya test deterministik. `createServiceCtx` adalah satu-satunya
// tempat `Date.now()` boleh dipanggil.
import type { Context } from "hono";
import type { Actor, OrgScope, TenantScope } from "../../shared/types";
import type { AppEnv } from "../app-env";
import { type Db, getDb } from "../db/client";

/** Asal penulisan data: dari UI (`manual`) atau dari AI setelah approval (`ai`). */
export type ServiceSource = "manual" | "ai";

export type ServiceCtx = {
  db: Db;
  actor: Actor;
  source: ServiceSource;
  /** Epoch ms UTC. */
  now: number;
  /**
   * Tenant_Akses, Pilihan_Tenant, dan keanggotaan actor, disusun `withSession`.
   * Filter Tenant hanya lewat `tenant-scope.ts`.
   */
  tenants: TenantScope;
  /** Jangkauan organisasi actor. Filter jangkauan hanya lewat `tenant-scope.ts`. */
  org: OrgScope;
};

/** Membuat konteks service dari request Hono yang sudah lewat `withSession`. */
export function createServiceCtx(c: Context<AppEnv>): ServiceCtx {
  return {
    db: getDb(c.env),
    actor: c.var.actor,
    source: "manual",
    now: Date.now(),
    tenants: c.var.tenants,
    org: c.var.org,
  };
}
