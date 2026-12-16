// Daftar tim (Anggota aktif Tenant terpilih beserta produknya) untuk prompt
// dan tool AI.
import { and, asc, eq, sql } from "drizzle-orm";
import type { TenantRef } from "../../shared/types";
import { schema } from "../db/client";
import type { TeamMember } from "../google/scope";
import type { ServiceCtx } from "./context";
import {
  activeMembersOf,
  hideAdminsFromNonAdmin,
  inReach,
  inSelectedTenants,
  inTenants,
} from "./tenant-scope";

export type TeamPerson = TeamMember & {
  /** Nama produk aktif yang dipegang di Tenant terpilih. */
  products: string[];
  /** Tenant terpilih tempat orang ini Anggota aktif, urut nama. */
  tenants: TenantRef[];
};

const { personnel, personnelProducts, products, tenantMembers, tenants } =
  schema;

/**
 * Anggota aktif Tenant di Pilihan_Tenant, dengan Tenant dan produk aktif yang
 * dipegang di Tenant terpilih. Dimuat dalam satu batch.
 */
export async function loadTeam(ctx: ServiceCtx): Promise<TeamPerson[]> {
  const selected = ctx.tenants.selected;
  const [people, links, memberships] = await ctx.db.batch([
    ctx.db
      .select({
        id: personnel.id,
        email: personnel.email,
        fullName: personnel.fullName,
        shortName: personnel.shortName,
        role: personnel.role,
        userId: personnel.userId,
        isAdmin: personnel.isAdmin,
      })
      .from(personnel)
      .where(
        and(
          eq(personnel.active, true),
          sql`${personnel.id} IN ${activeMembersOf(selected)}`,
          hideAdminsFromNonAdmin(ctx, personnel.id),
          // AI hanya mengenal orang dalam jangkauan organisasi actor.
          inReach(ctx, personnel.id),
        ),
      )
      .orderBy(asc(personnel.fullName)),
    ctx.db
      .select({
        personnelId: personnelProducts.personnelId,
        name: products.name,
      })
      .from(personnelProducts)
      .innerJoin(products, eq(products.id, personnelProducts.productId))
      .where(
        and(
          eq(products.active, true),
          inTenants(personnelProducts.tenantId, selected),
        ),
      )
      .orderBy(asc(products.name)),
    ctx.db
      .select({
        personnelId: tenantMembers.personnelId,
        id: tenants.id,
        name: tenants.name,
      })
      .from(tenantMembers)
      .innerJoin(tenants, eq(tenants.id, tenantMembers.tenantId))
      .where(
        and(
          eq(tenantMembers.active, true),
          eq(tenants.status, "active"),
          inSelectedTenants(ctx, tenantMembers.tenantId),
        ),
      )
      .orderBy(asc(tenants.name), asc(tenants.id)),
  ]);

  const productsByPerson = new Map<string, string[]>();
  for (const link of links) {
    const list = productsByPerson.get(link.personnelId) ?? [];
    list.push(link.name);
    productsByPerson.set(link.personnelId, list);
  }
  const tenantsByPerson = new Map<string, TenantRef[]>();
  for (const row of memberships) {
    const list = tenantsByPerson.get(row.personnelId) ?? [];
    list.push({ id: row.id, name: row.name });
    tenantsByPerson.set(row.personnelId, list);
  }
  return people.map((person) => ({
    ...person,
    email: person.email.toLowerCase(),
    products: productsByPerson.get(person.id) ?? [],
    tenants: tenantsByPerson.get(person.id) ?? [],
  }));
}
