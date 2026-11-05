import { describe, expect, it } from "vitest";
import type { Actor } from "../../shared/types";
import { buildMe } from "../../worker/services/me";

const base: Actor = {
  personnelId: "psn_test",
  userId: "usr_test",
  email: "tes@berca.co.id",
  fullName: "Tes Pengguna",
  shortName: "Tes",
  role: "staff",
  isAdmin: false,
};

describe("buildMe", () => {
  it("staff biasa tidak punya izin admin", () => {
    expect(buildMe(base).permissions).toEqual({
      manageUsers: false,
      manageSettings: false,
      manageProducts: false,
      manageDivisions: false,
      manageAllRecords: false,
      mergeMasterData: false,
      manageSuggestions: false,
    });
  });

  it("manager non-admin tidak punya izin admin", () => {
    expect(buildMe({ ...base, role: "manager" }).permissions).toEqual({
      manageUsers: false,
      manageSettings: false,
      manageProducts: true,
      manageDivisions: false,
      manageAllRecords: true,
      mergeMasterData: false,
      manageSuggestions: false,
    });
  });

  it("admin (role staff) punya izin kelola user dan settings", () => {
    const me = buildMe({ ...base, isAdmin: true });
    expect(me.actor.role).toBe("staff");
    expect(me.permissions).toEqual({
      manageUsers: true,
      manageSettings: true,
      manageProducts: true,
      manageDivisions: true,
      manageAllRecords: true,
      mergeMasterData: true,
      manageSuggestions: true,
    });
  });

  it("tidak membocorkan userId internal", () => {
    expect(buildMe(base).actor).not.toHaveProperty("userId");
  });
});
