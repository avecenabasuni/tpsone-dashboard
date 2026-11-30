import { describe, expect, it } from "vitest";
import type { Actor } from "../../shared/types";
import { buildMe } from "../../worker/services/me";
import { firstTenantScope } from "../helpers/service-ctx";

const base: Actor = {
  personnelId: "psn_test",
  userId: "usr_test",
  email: "tes@berca.co.id",
  fullName: "Tes Pengguna",
  shortName: "Tes",
  role: "staff",
  isAdmin: false,
};

// Actor Anggota Tenant_Pertama dengan pilihan [TPS 1], sama seperti setiap
// personnel aktif di Tahap_1.
const scope = firstTenantScope();

describe("buildMe", () => {
  it("staff biasa tidak punya izin admin", () => {
    expect(buildMe(base, scope).permissions).toEqual({
      manageUsers: false,
      manageSettings: false,
      manageProducts: false,
      manageDivisions: false,
      manageAllRecords: false,
      mergeMasterData: false,
      manageSuggestions: false,
      manageTenants: false,
      manageActivityTypes: false,
    });
  });

  it("manager non-admin tidak punya izin admin", () => {
    expect(buildMe({ ...base, role: "manager" }, scope).permissions).toEqual({
      manageUsers: false,
      manageSettings: false,
      manageProducts: true,
      manageDivisions: false,
      manageAllRecords: true,
      mergeMasterData: false,
      manageSuggestions: false,
      manageTenants: false,
      manageActivityTypes: false,
    });
  });

  it("admin (role staff) punya izin kelola user dan settings", () => {
    const me = buildMe({ ...base, isAdmin: true }, scope);
    expect(me.actor.role).toBe("staff");
    expect(me.permissions).toEqual({
      manageUsers: true,
      manageSettings: true,
      manageProducts: true,
      manageDivisions: true,
      manageAllRecords: true,
      mergeMasterData: true,
      manageSuggestions: true,
      manageTenants: true,
      manageActivityTypes: true,
    });
  });

  it("tidak membocorkan userId internal", () => {
    expect(buildMe(base, scope).actor).not.toHaveProperty("userId");
  });

  it("mengembalikan Tenant_Akses dengan peran dan flag per Tenant", () => {
    expect(buildMe(base, scope).tenants).toEqual({
      access: [
        {
          id: "tnt_tps1",
          name: "TPS 1",
          role: "member",
          manage_records: false,
          manage_products: false,
          can_create: true,
        },
      ],
      selected: ["tnt_tps1"],
    });
  });

  it("flag menu hanya dari Tenant terpilih", () => {
    const manager = { ...base, role: "manager" as const };
    const twoTenants = {
      access: [
        { id: "tnt_a", name: "A" },
        { id: "tnt_b", name: "B" },
      ],
      selected: ["tnt_b"],
      memberships: [{ tenantId: "tnt_a", isTenantAdmin: false }],
    };
    const me = buildMe(manager, twoTenants);
    expect(me.tenants.access.map((t) => [t.id, t.role])).toEqual([
      ["tnt_a", "member"],
      ["tnt_b", "none"],
    ]);
    // Manager hanya mengelola Tenant A, tetapi yang terpilih hanya B.
    expect(me.permissions.manageAllRecords).toBe(false);
    expect(me.permissions.manageProducts).toBe(false);
  });

  it("access kosong: pilihan kosong dan tanpa flag kelola data", () => {
    const empty = { access: [], selected: [], memberships: [] };
    const me = buildMe({ ...base, role: "manager" }, empty);
    expect(me.tenants).toEqual({ access: [], selected: [] });
    expect(me.permissions.manageAllRecords).toBe(false);
  });
});
