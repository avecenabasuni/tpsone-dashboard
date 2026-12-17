import { describe, expect, it } from "vitest";
import type { Actor } from "../../shared/types";
import { buildMe } from "../../worker/services/me";
import { firstTenantScope, orgScopeFor } from "../helpers/service-ctx";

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
    expect(buildMe(base, scope, orgScopeFor(base)).permissions).toEqual({
      manageUsers: false,
      manageSettings: false,
      manageProducts: false,
      manageDivisions: false,
      manageTeamRecords: false,
      mergeMasterData: false,
      manageSuggestions: false,
      manageAiProviders: false,
      manageTenants: false,
      manageActivityTypes: false,
    });
  });

  it("manager dengan bawahan tidak punya izin admin", () => {
    const manager = { ...base, role: "manager" as const };
    const org = orgScopeFor(manager, ["psn_bawahan"]);
    const me = buildMe(manager, scope, org);
    expect(me.org.subordinate_ids).toEqual(["psn_bawahan"]);
    expect(me.permissions).toEqual({
      manageUsers: false,
      manageSettings: false,
      manageProducts: true,
      manageDivisions: false,
      manageTeamRecords: true,
      mergeMasterData: false,
      manageSuggestions: false,
      manageAiProviders: false,
      manageTenants: false,
      manageActivityTypes: false,
    });
  });

  it("manager tanpa bawahan tidak bisa mencatat untuk orang lain", () => {
    const manager = { ...base, role: "manager" as const };
    expect(
      buildMe(manager, scope, orgScopeFor(manager)).permissions
        .manageTeamRecords,
    ).toBe(false);
  });

  it("admin punya izin kelola user dan settings", () => {
    const admin = { ...base, role: "admin" as const, isAdmin: true };
    const me = buildMe(admin, scope, orgScopeFor(admin));
    expect(me.actor.role).toBe("admin");
    expect(me.permissions).toEqual({
      manageUsers: true,
      manageSettings: true,
      manageProducts: true,
      manageDivisions: true,
      manageTeamRecords: true,
      mergeMasterData: true,
      manageSuggestions: true,
      manageAiProviders: true,
      manageTenants: true,
      manageActivityTypes: true,
    });
  });

  it("tidak membocorkan userId internal", () => {
    expect(buildMe(base, scope, orgScopeFor(base)).actor).not.toHaveProperty(
      "userId",
    );
  });

  it("mengembalikan Tenant_Akses dengan peran dan flag per Tenant", () => {
    expect(buildMe(base, scope, orgScopeFor(base)).tenants).toEqual({
      access: [
        {
          id: "tnt_tps1",
          name: "TPS 1",
          division: "tps",
          role: "member",
          manage_records: false,
          manage_products: false,
          add_products: true,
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
    const me = buildMe(manager, twoTenants, orgScopeFor(manager));
    expect(me.tenants.access.map((t) => [t.id, t.role])).toEqual([
      ["tnt_a", "member"],
      ["tnt_b", "none"],
    ]);
    // Manager hanya mengelola produk Tenant A, tetapi yang terpilih hanya B.
    expect(me.permissions.manageProducts).toBe(false);
  });

  it("access kosong: pilihan kosong dan tanpa flag kelola data", () => {
    const empty = { access: [], selected: [], memberships: [] };
    const me = buildMe({ ...base, role: "manager" }, empty, orgScopeFor(base));
    expect(me.tenants).toEqual({ access: [], selected: [] });
    expect(me.permissions.manageProducts).toBe(false);
  });
});
