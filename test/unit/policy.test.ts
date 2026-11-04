import { describe, expect, it } from "vitest";
import type { Actor, Role } from "../../shared/types";
import {
  canAssignOwner,
  canEditProject,
  canManageAllRecords,
  canManageDivisions,
  canManageProducts,
  canManageSettings,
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

describe("matriks izin (design.md, Authorization Matrix)", () => {
  it("staff non-admin tidak punya izin apa pun", () => {
    const actor = makeActor("staff", false);
    expect(canManageProducts(actor)).toBe(false);
    expect(canManageDivisions(actor)).toBe(false);
    expect(canManageUsers(actor)).toBe(false);
    expect(canManageSettings(actor)).toBe(false);
  });

  it("manager non-admin hanya boleh mengelola produk", () => {
    const actor = makeActor("manager", false);
    expect(canManageProducts(actor)).toBe(true);
    expect(canManageDivisions(actor)).toBe(false);
    expect(canManageUsers(actor)).toBe(false);
    expect(canManageSettings(actor)).toBe(false);
  });

  it("admin ber-role staff boleh semua, termasuk mengelola produk", () => {
    const actor = makeActor("staff", true);
    expect(canManageProducts(actor)).toBe(true);
    expect(canManageDivisions(actor)).toBe(true);
    expect(canManageUsers(actor)).toBe(true);
    expect(canManageSettings(actor)).toBe(true);
  });

  it("manager yang juga admin boleh semua", () => {
    const actor = makeActor("manager", true);
    expect(canManageProducts(actor)).toBe(true);
    expect(canManageDivisions(actor)).toBe(true);
    expect(canManageUsers(actor)).toBe(true);
  });
});

describe("izin project dan master data", () => {
  const project = { ownerId: "psn_test" };
  const othersProject = { ownerId: "psn_lain" };

  it("staff non-admin hanya mengedit project sendiri dan tidak bisa merge", () => {
    const actor = makeActor("staff", false);
    expect(canEditProject(actor, project)).toBe(true);
    expect(canEditProject(actor, othersProject)).toBe(false);
    expect(canAssignOwner(actor, "psn_test")).toBe(true);
    expect(canAssignOwner(actor, "psn_lain")).toBe(false);
    expect(canManageAllRecords(actor)).toBe(false);
    expect(canRenameOrMergeMaster(actor)).toBe(false);
  });

  it("manager mengedit project siapa pun tetapi tidak bisa merge master", () => {
    const actor = makeActor("manager", false);
    expect(canEditProject(actor, othersProject)).toBe(true);
    expect(canAssignOwner(actor, "psn_lain")).toBe(true);
    expect(canRenameOrMergeMaster(actor)).toBe(false);
  });

  it("admin ber-role staff mengedit semua project dan boleh merge", () => {
    const actor = makeActor("staff", true);
    expect(canEditProject(actor, othersProject)).toBe(true);
    expect(canRenameOrMergeMaster(actor)).toBe(true);
  });
});
