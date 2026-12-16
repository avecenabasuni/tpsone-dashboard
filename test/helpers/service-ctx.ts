// Helper test: `ServiceCtx` buatan untuk memanggil service langsung.
//
// Default `tenants` = Tenant_Pertama `tnt_tps1`, sama dengan hasil `withSession`
// untuk actor yang dibuat `createTestActor` tanpa opsi keanggotaan, supaya test
// lama tetap berjalan tanpa mengubah nilai yang diharapkan (Req 19.7).
import { env } from "cloudflare:workers";
import { computeOrgReach, descendantsOf, type OrgNode } from "../../shared/org";
import { FIRST_TENANT_ID, FIRST_TENANT_NAME } from "../../shared/tenant";
import type { Actor, OrgScope, TenantScope } from "../../shared/types";
import { getDb, schema } from "../../worker/db/client";
import type { ServiceCtx } from "../../worker/services/context";

/** Scope Anggota (bukan Admin_Tenant) Tenant_Pertama dengan pilihan [TPS 1]. */
export function firstTenantScope(): TenantScope {
  return {
    access: [{ id: FIRST_TENANT_ID, name: FIRST_TENANT_NAME }],
    selected: [FIRST_TENANT_ID],
    memberships: [{ tenantId: FIRST_TENANT_ID, isTenantAdmin: false }],
  };
}

/**
 * Jangkauan organisasi tanpa membaca DB: admin semua data, selain itu diri
 * sendiri ditambah `subordinateIds`. Untuk pohon dari DB pakai `loadOrgScope`.
 */
export function orgScopeFor(
  actor: Actor,
  subordinateIds: string[] = [],
): OrgScope {
  if (actor.role === "admin") return { reach: { kind: "all" }, subordinateIds };
  if (actor.role === "gm") {
    return { reach: { kind: "non_admin", adminIds: [] }, subordinateIds };
  }
  return {
    reach: { kind: "ids", ids: [actor.personnelId, ...subordinateIds] },
    subordinateIds,
  };
}

/** Jangkauan organisasi actor dari isi tabel personnel (sama dengan `withSession`). */
export async function loadOrgScope(actor: Actor): Promise<OrgScope> {
  const nodes: OrgNode[] = await getDb(env)
    .select({
      id: schema.personnel.id,
      supervisorId: schema.personnel.supervisorId,
      role: schema.personnel.role,
    })
    .from(schema.personnel);
  const self = { id: actor.personnelId, role: actor.role };
  return {
    reach: computeOrgReach(self, nodes),
    subordinateIds: descendantsOf(actor.personnelId, nodes),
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
    org: orgScopeFor(actor),
    ...overrides,
  };
}
