// Profil actor untuk UI: identitas, flag izin, dan Tenant_Akses.
//
// Flag izin berasal dari `worker/policy.ts` (bukan pengecekan role ad hoc).
// UI hanya memakainya untuk menyembunyikan menu atau tombol; penegakan tetap
// di service.
import type {
  Actor,
  MeResponse,
  OrgScope,
  TenantAccessView,
  TenantScope,
} from "../../shared/types";
import {
  canAddProduct,
  canCreateInTenant,
  canManageActivityTypes,
  canManageAiProviders,
  canManageDivisions,
  canManageOthers,
  canManageProducts,
  canManageSettings,
  canManageSuggestions,
  canManageTenantRecords,
  canManageTenants,
  canManageUsers,
  canRenameOrMergeMaster,
} from "../policy";
import { roleInScope } from "./tenant-scope";

export function buildMe(
  actor: Actor,
  scope: TenantScope,
  org: OrgScope,
): MeResponse {
  const access: TenantAccessView[] = scope.access.map((tenant) => {
    const role = roleInScope(scope, tenant.id);
    return {
      id: tenant.id,
      name: tenant.name,
      division: scope.divisions?.[tenant.id] ?? "tps",
      role,
      manage_records: canManageTenantRecords(actor, role),
      manage_products: canManageProducts(actor, role),
      add_products: canAddProduct(actor, role),
      can_create: canCreateInTenant(actor, role),
    };
  });
  const selected = access.filter((t) => scope.selected.includes(t.id));

  return {
    actor: {
      personnelId: actor.personnelId,
      email: actor.email,
      fullName: actor.fullName,
      shortName: actor.shortName,
      role: actor.role,
      isAdmin: actor.isAdmin,
    },
    permissions: {
      manageUsers: canManageUsers(actor),
      manageSettings: canManageSettings(actor),
      // Untuk menu: berlaku di minimal satu Tenant terpilih.
      manageProducts: selected.some((t) => t.manage_products),
      manageDivisions: canManageDivisions(actor),
      manageTeamRecords: canManageOthers(actor, org),
      mergeMasterData: canRenameOrMergeMaster(actor),
      manageSuggestions: canManageSuggestions(actor),
      manageAiProviders: canManageAiProviders(actor),
      manageTenants: canManageTenants(actor),
      manageActivityTypes: canManageActivityTypes(actor),
    },
    tenants: { access, selected: scope.selected },
    org: { subordinate_ids: [...org.subordinateIds] },
  };
}
