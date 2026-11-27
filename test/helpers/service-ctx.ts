// Helper test: `ServiceCtx` buatan untuk memanggil service langsung.
//
// Default `tenants` = Tenant_Pertama `tnt_tps1`, sama dengan hasil `withSession`
// untuk actor yang dibuat `createTestActor` tanpa opsi keanggotaan, supaya test
// lama tetap berjalan tanpa mengubah nilai yang diharapkan (Req 19.7).
import { env } from "cloudflare:workers";
import { FIRST_TENANT_ID, FIRST_TENANT_NAME } from "../../shared/tenant";
import type { Actor, TenantScope } from "../../shared/types";
import { getDb } from "../../worker/db/client";
import type { ServiceCtx } from "../../worker/services/context";

/** Scope Anggota (bukan Admin_Tenant) Tenant_Pertama dengan pilihan [TPS 1]. */
export function firstTenantScope(): TenantScope {
  return {
    access: [{ id: FIRST_TENANT_ID, name: FIRST_TENANT_NAME }],
    selected: [FIRST_TENANT_ID],
    memberships: [{ tenantId: FIRST_TENANT_ID, isTenantAdmin: false }],
  };
}

export function createServiceCtxForTest(
  actor: Actor,
  overrides: Partial<ServiceCtx> = {},
): ServiceCtx {
  return {
    db: getDb(env),
    actor,
    source: "manual",
    now: Date.now(),
    tenants: firstTenantScope(),
    ...overrides,
  };
}
