import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { ROLES, type Role } from "../../shared/org";
import type {
  Actor,
  OrgScope,
  TenantRole,
  TenantScope,
} from "../../shared/types";
import {
  canAccessThread,
  canAssignOwner,
  canCreateInTenant,
  canEditActivity,
  canEditCertification,
  canEditProject,
  canFilterMailboxBy,
  canManageActivityTypes,
  canManageDivisions,
  canManageProducts,
  canManageSettings,
  canManageSuggestions,
  canManageTenantRecords,
  canManageTenants,
  canManageUsers,
  canReadCalendarOf,
  canRenameOrMergeMaster,
} from "../../worker/policy";
import { buildMe } from "../../worker/services/me";

// Model referensi RBAC hierarki, ditulis terpisah dari `policy.ts`:
// - Admin (role `admin`): semua hak di setiap Tenant.
// - Data bisnis: pemilik atau atasannya; non-admin wajib Anggota Tenant data,
//   kecuali GM yang bekerja lintas departemen.
// - Master data Tenant: Admin_Tenant, atau manager/GM yang Anggota.
// - Google: diri sendiri, atau bawahan non-admin yang aktif di pilihan.
type Relation = "self" | "subordinate" | "other";

const OWNER_ID: Record<Relation, string> = {
  self: "psn_actor",
  subordinate: "psn_bawahan",
  other: "psn_lain",
};

function makeActor(role: Role): Actor {
  return {
    personnelId: OWNER_ID.self,
    userId: "usr_actor",
    email: "actor@berca.co.id",
    fullName: "Actor",
    shortName: "Actor",
    role,
    isAdmin: role === "admin",
  };
}

function orgOf(hasSubordinate: boolean): OrgScope {
  const subordinateIds = hasSubordinate ? [OWNER_ID.subordinate] : [];
  return {
    reach: { kind: "ids", ids: [OWNER_ID.self, ...subordinateIds] },
    subordinateIds,
  };
}

function expectedRecordEdit(
  role: Role,
  tenantRole: TenantRole,
  relation: Relation,
  hasSubordinate: boolean,
): boolean {
  if (role === "admin") return true;
  if (tenantRole === "none" && role !== "gm") return false;
  return relation === "self" || (relation === "subordinate" && hasSubordinate);
}

function expectedManageMaster(role: Role, tenantRole: TenantRole): boolean {
  return (
    role === "admin" ||
    tenantRole === "tenant_admin" ||
    (tenantRole === "member" && (role === "manager" || role === "gm"))
  );
}

const roleArb = fc.constantFrom(...ROLES);
const tenantRoleArb = fc.constantFrom<TenantRole>(
  "none",
  "member",
  "tenant_admin",
);
const relationArb = fc.constantFrom<Relation>("self", "subordinate", "other");

describe("model policy RBAC hierarki per Tenant", () => {
  it("setiap fungsi policy sama dengan model referensi", () => {
    fc.assert(
      fc.property(
        roleArb,
        tenantRoleArb,
        relationArb,
        fc.boolean(),
        fc.array(tenantRoleArb, { maxLength: 3 }),
        fc.boolean(),
        fc.boolean(),
        (
          role,
          tenantRole,
          relation,
          hasSubordinate,
          ownerRoles,
          activeInSelection,
          targetIsAdmin,
        ) => {
          const actor = makeActor(role);
          const org = orgOf(hasSubordinate);
          const ownerId = OWNER_ID[relation];
          const edit = expectedRecordEdit(
            role,
            tenantRole,
            relation,
            hasSubordinate,
          );

          expect(canEditProject(actor, tenantRole, org, { ownerId })).toBe(
            edit,
          );
          expect(
            canEditActivity(actor, tenantRole, org, { personnelId: ownerId }),
          ).toBe(edit);
          expect(canAssignOwner(actor, tenantRole, org, ownerId)).toBe(edit);
          expect(canManageProducts(actor, tenantRole)).toBe(
            expectedManageMaster(role, tenantRole),
          );
          expect(canManageTenantRecords(actor, tenantRole)).toBe(
            expectedManageMaster(role, tenantRole),
          );
          expect(canCreateInTenant(actor, tenantRole)).toBe(
            role === "admin" || role === "gm" || tenantRole !== "none",
          );

          // Hak global hanya admin, apa pun peran di Tenant.
          for (const fn of [
            canManageTenants,
            canManageUsers,
            canManageSettings,
            canManageSuggestions,
            canRenameOrMergeMaster,
            canManageDivisions,
            canManageActivityTypes,
          ]) {
            expect(fn(actor)).toBe(role === "admin");
          }

          // Sertifikasi: milik sendiri, admin, atau atasan yang boleh
          // mengelola data di salah satu Tenant tempat sertifikasi terlihat.
          const certExpected =
            relation === "self" ||
            role === "admin" ||
            ownerRoles.some((r) =>
              expectedRecordEdit(role, r, relation, hasSubordinate),
            );
          expect(
            canEditCertification(actor, ownerRoles, org, {
              personnelId: ownerId,
            }),
          ).toBe(certExpected);

          const target = {
            personnelId: ownerId,
            email:
              relation === "self"
                ? "ACTOR@berca.co.id"
                : `${ownerId}@berca.co.id`,
            activeInSelection,
            isAdmin: targetIsAdmin,
          };
          const googleExpected =
            relation === "self" ||
            (relation === "subordinate" &&
              hasSubordinate &&
              activeInSelection &&
              !targetIsAdmin);
          expect(canReadCalendarOf(actor, org, target)).toBe(googleExpected);
          expect(canFilterMailboxBy(actor, org, target)).toBe(googleExpected);

          // Chat thread: hanya pemilik.
          expect(canAccessThread(actor, { personnelId: ownerId })).toBe(
            relation === "self",
          );
        },
      ),
      { numRuns: 200 },
    );
  });

  it("flag per Tenant di /api/me sama dengan fungsi policy", () => {
    const ids = ["tnt_a", "tnt_b", "tnt_c"];
    fc.assert(
      fc.property(
        roleArb,
        fc.boolean(),
        fc.uniqueArray(fc.constantFrom(...ids), { minLength: 1 }),
        fc.array(tenantRoleArb, { minLength: 3, maxLength: 3 }),
        fc.nat(),
        (role, hasSubordinate, accessIds, roles, pick) => {
          const actor = makeActor(role);
          const memberships = accessIds.flatMap((id, i) => {
            const r = roles[i] ?? "none";
            return r === "none"
              ? []
              : [{ tenantId: id, isTenantAdmin: r === "tenant_admin" }];
          });
          const selected = [accessIds[pick % accessIds.length] as string];
          const scope: TenantScope = {
            access: accessIds.map((id) => ({ id, name: id })),
            selected,
            memberships,
          };
          const org = orgOf(hasSubordinate);
          const me = buildMe(actor, scope, org);
          expect(me.tenants.selected).toEqual(selected);
          for (const entry of me.tenants.access) {
            const m = memberships.find((x) => x.tenantId === entry.id);
            const tenantRole: TenantRole = !m
              ? "none"
              : m.isTenantAdmin
                ? "tenant_admin"
                : "member";
            expect(entry.role).toBe(tenantRole);
            expect(entry.manage_records).toBe(
              canManageTenantRecords(actor, tenantRole),
            );
            expect(entry.manage_products).toBe(
              canManageProducts(actor, tenantRole),
            );
            expect(entry.can_create).toBe(canCreateInTenant(actor, tenantRole));
          }
          const chosen = me.tenants.access.filter((t) =>
            selected.includes(t.id),
          );
          expect(me.permissions.manageTeamRecords).toBe(
            role === "admin" || hasSubordinate,
          );
          expect(me.permissions.manageProducts).toBe(
            chosen.some((t) => t.manage_products),
          );
          expect(me.permissions.manageTenants).toBe(role === "admin");
          expect(me.org.subordinate_ids).toEqual(org.subordinateIds);
        },
      ),
      { numRuns: 100 },
    );
  });
});
