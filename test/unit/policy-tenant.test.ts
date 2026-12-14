import fc from "fast-check";
import { describe, expect, it } from "vitest";
import type { Actor, TenantRole, TenantScope } from "../../shared/types";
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

// Kolom Authorization Matrix (design.md multi-tenant). `outsider` = bukan
// Anggota aktif Tenant itu dan bukan Admin_Global (data Tenant itu tidak
// terlihat, tetapi fungsi policy tetap harus menolak).
type Column = "staff" | "manager" | "tenant_admin" | "global" | "outsider";

function columnOf(actor: Actor, role: TenantRole): Column {
  if (actor.isAdmin) return "global";
  if (role === "tenant_admin") return "tenant_admin";
  if (role === "member") return actor.role === "manager" ? "manager" : "staff";
  return "outsider";
}

type Row = Record<Column, boolean>;
const row = (
  staff: boolean,
  manager: boolean,
  tenantAdmin: boolean,
  global: boolean,
  outsider: boolean,
): Row => ({ staff, manager, tenant_admin: tenantAdmin, global, outsider });

/** Tabel referensi yang ditulis dari Authorization Matrix. */
const MATRIX = {
  // Project, stage, aktivitas: data milik sendiri.
  editOwn: row(true, true, true, true, false),
  // Project, stage, aktivitas: data milik orang lain di Tenant itu.
  editOthers: row(false, true, true, true, false),
  // Produk dan penugasan produk.
  manageProducts: row(false, true, true, true, false),
  // Kelola data milik siapa pun (flag `manage_records`).
  manageRecords: row(false, true, true, true, false),
  // Tambah data di Tenant itu (Field_Tenant).
  createIn: row(true, true, true, true, false),
  // Hak global: Tenant, keanggotaan, personnel, merge, divisi, settings, saran.
  globalOnly: row(false, false, false, true, false),
  // Tipe aktivitas: tambah (pilih terbuka untuk semua, Req 5.6).
  addActivityType: row(false, false, false, true, false),
} as const;

const actorArb = fc.record({
  role: fc.constantFrom("staff" as const, "manager" as const),
  isAdmin: fc.boolean(),
});
const roleArb = fc.constantFrom<TenantRole>("none", "member", "tenant_admin");

function makeActor(role: "staff" | "manager", isAdmin: boolean): Actor {
  return {
    personnelId: "psn_actor",
    userId: "usr_actor",
    email: "actor@berca.co.id",
    fullName: "Actor",
    shortName: "Actor",
    role,
    isAdmin,
  };
}

describe("model policy per Tenant", () => {
  // Feature: multi-tenant, Property 3: Model policy per Tenant
  it("setiap fungsi policy sama dengan tabel referensi Authorization Matrix", () => {
    fc.assert(
      fc.property(
        actorArb,
        roleArb,
        fc.boolean(),
        fc.array(roleArb, { maxLength: 3 }),
        fc.boolean(),
        fc.boolean(),
        fc.constantFrom<"staff" | "manager">("staff", "manager"),
        fc.boolean(),
        (
          a,
          role,
          ownsData,
          ownerRoles,
          targetIsSelf,
          activeInSelection,
          targetRole,
          targetIsAdmin,
        ) => {
          const actor = makeActor(a.role, a.isAdmin);
          const column = columnOf(actor, role);
          const ownerId = ownsData ? actor.personnelId : "psn_lain";
          const edit = ownsData ? MATRIX.editOwn : MATRIX.editOthers;

          expect(canEditProject(actor, role, { ownerId })).toBe(edit[column]);
          expect(canEditActivity(actor, role, { personnelId: ownerId })).toBe(
            edit[column],
          );
          expect(canAssignOwner(actor, role, ownerId)).toBe(edit[column]);
          expect(canManageProducts(actor, role)).toBe(
            MATRIX.manageProducts[column],
          );
          expect(canManageTenantRecords(actor, role)).toBe(
            MATRIX.manageRecords[column],
          );
          expect(canCreateInTenant(actor, role)).toBe(MATRIX.createIn[column]);

          // Hak global tidak bergantung pada peran di Tenant.
          const global = MATRIX.globalOnly[actor.isAdmin ? "global" : "staff"];
          for (const fn of [
            canManageTenants,
            canManageUsers,
            canManageSettings,
            canManageSuggestions,
            canRenameOrMergeMaster,
            canManageDivisions,
          ]) {
            expect(fn(actor)).toBe(global);
          }
          // Tipe aktivitas: hanya kolom Admin_Global, termasuk Admin_Tenant
          // dan manager yang ditolak.
          expect(canManageActivityTypes(actor)).toBe(
            MATRIX.addActivityType[column],
          );

          // Sertifikasi: milik sendiri, Admin_Global, atau pengelola di salah
          // satu Tenant tempat sertifikasi pemilik itu terlihat.
          const certExpected =
            ownsData ||
            actor.isAdmin ||
            ownerRoles.some((r) => MATRIX.manageRecords[columnOf(actor, r)]);
          expect(
            canEditCertification(actor, ownerRoles, { personnelId: ownerId }),
          ).toBe(certExpected);

          // Google: diri sendiri, atau manager untuk staff (bukan
          // Admin_Global) yang Anggota aktif Tenant terpilih. Memakai `role`
          // actor, bukan `isAdmin` actor atau Admin_Tenant.
          const target = {
            email: targetIsSelf ? "ACTOR@berca.co.id" : "lain@berca.co.id",
            activeInSelection,
            role: targetRole,
            isAdmin: targetIsAdmin,
          };
          const googleExpected =
            targetIsSelf ||
            (actor.role === "manager" &&
              activeInSelection &&
              targetRole === "staff" &&
              !targetIsAdmin);
          expect(canReadCalendarOf(actor, target)).toBe(googleExpected);
          expect(canFilterMailboxBy(actor, target)).toBe(googleExpected);

          // Chat thread: hanya pemilik.
          expect(canAccessThread(actor, { personnelId: ownerId })).toBe(
            ownsData,
          );
        },
      ),
      { numRuns: 100 },
    );
  });

  // Feature: multi-tenant, Property 3: Model policy per Tenant
  it("flag per Tenant di /api/me sama dengan fungsi policy", () => {
    const ids = ["tnt_a", "tnt_b", "tnt_c"];
    fc.assert(
      fc.property(
        actorArb,
        fc.uniqueArray(fc.constantFrom(...ids), { minLength: 1 }),
        fc.array(roleArb, { minLength: 3, maxLength: 3 }),
        fc.nat(),
        (a, accessIds, roles, pick) => {
          const actor = makeActor(a.role, a.isAdmin);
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
          const me = buildMe(actor, scope);
          expect(me.tenants.selected).toEqual(selected);
          for (const entry of me.tenants.access) {
            const m = memberships.find((x) => x.tenantId === entry.id);
            const role: TenantRole = !m
              ? "none"
              : m.isTenantAdmin
                ? "tenant_admin"
                : "member";
            expect(entry.role).toBe(role);
            expect(entry.manage_records).toBe(
              canManageTenantRecords(actor, role),
            );
            expect(entry.manage_products).toBe(canManageProducts(actor, role));
            expect(entry.can_create).toBe(canCreateInTenant(actor, role));
          }
          const chosen = me.tenants.access.filter((t) =>
            selected.includes(t.id),
          );
          expect(me.permissions.manageAllRecords).toBe(
            chosen.some((t) => t.manage_records),
          );
          expect(me.permissions.manageProducts).toBe(
            chosen.some((t) => t.manage_products),
          );
          expect(me.permissions.manageTenants).toBe(actor.isAdmin);
          expect(me.permissions.manageActivityTypes).toBe(
            canManageActivityTypes(actor),
          );
        },
      ),
      { numRuns: 100 },
    );
  });
});
