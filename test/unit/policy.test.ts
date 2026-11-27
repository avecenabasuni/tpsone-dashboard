import { describe, expect, it } from "vitest";
import type { Actor, Role } from "../../shared/types";
import {
  canAssignOwner,
  canEditProject,
  canManageDivisions,
  canManageProducts,
  canManageSettings,
  canManageTenantRecords,
  canManageUsers,
  canRenameOrMergeMaster,
} from "../../worker/policy";

function makeActor(role: Role, isAdmin: boolean): Actor {
  return {
    personnelId: "psn_test",
    userId: "usr_test",
    email: "tes@berca.co.id",
    fullName: "Tes Pengguna",
    shortName: "Tes",
    role,
    isAdmin,
  };
}

// Di Tahap_1 setiap personnel aktif adalah Anggota (bukan Admin_Tenant) TPS 1,
// jadi peran di Tenant pemilik data selalu `member`. Model lengkap per Tenant
// diuji di `policy-tenant.test.ts`.
const role = "member" as const;

describe("matriks izin (design.md, Authorization Matrix)", () => {
  it("staff non-admin tidak punya izin apa pun", () => {
    const actor = makeActor("staff", false);
    expect(canManageProducts(actor, role)).toBe(false);
    expect(canManageDivisions(actor)).toBe(false);
    expect(canManageUsers(actor)).toBe(false);
    expect(canManageSettings(actor)).toBe(false);
  });

  it("manager non-admin hanya boleh mengelola produk", () => {
    const actor = makeActor("manager", false);
    expect(canManageProducts(actor, role)).toBe(true);
    expect(canManageDivisions(actor)).toBe(false);
    expect(canManageUsers(actor)).toBe(false);
    expect(canManageSettings(actor)).toBe(false);
  });

  it("admin ber-role staff boleh semua, termasuk mengelola produk", () => {
    const actor = makeActor("staff", true);
    expect(canManageProducts(actor, role)).toBe(true);
    expect(canManageDivisions(actor)).toBe(true);
    expect(canManageUsers(actor)).toBe(true);
    expect(canManageSettings(actor)).toBe(true);
  });

  it("manager yang juga admin boleh semua", () => {
    const actor = makeActor("manager", true);
    expect(canManageProducts(actor, role)).toBe(true);
    expect(canManageDivisions(actor)).toBe(true);
    expect(canManageUsers(actor)).toBe(true);
  });
});

describe("izin project dan master data", () => {
  const project = { ownerId: "psn_test" };
  const othersProject = { ownerId: "psn_lain" };

  it("staff non-admin hanya mengedit project sendiri dan tidak bisa merge", () => {
    const actor = makeActor("staff", false);
    expect(canEditProject(actor, role, project)).toBe(true);
    expect(canEditProject(actor, role, othersProject)).toBe(false);
    expect(canAssignOwner(actor, role, "psn_test")).toBe(true);
    expect(canAssignOwner(actor, role, "psn_lain")).toBe(false);
    expect(canManageTenantRecords(actor, role)).toBe(false);
    expect(canRenameOrMergeMaster(actor)).toBe(false);
  });

  it("manager mengedit project siapa pun tetapi tidak bisa merge master", () => {
    const actor = makeActor("manager", false);
    expect(canEditProject(actor, role, othersProject)).toBe(true);
    expect(canAssignOwner(actor, role, "psn_lain")).toBe(true);
    expect(canRenameOrMergeMaster(actor)).toBe(false);
  });

  it("admin ber-role staff mengedit semua project dan boleh merge", () => {
    const actor = makeActor("staff", true);
    expect(canEditProject(actor, role, othersProject)).toBe(true);
    expect(canRenameOrMergeMaster(actor)).toBe(true);
  });
});
