import { describe, expect, it } from "vitest";
import type { Actor, Role } from "../../shared/types";
import {
  canManageDivisions,
  canManageProducts,
  canManageSettings,
  canManageUsers,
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
