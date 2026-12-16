import { describe, expect, it } from "vitest";
import type { Role } from "../../shared/org";
import type { Actor, OrgScope, TenantRole } from "../../shared/types";
import {
  canAddProduct,
  canAssignOwner,
  canCreateInTenant,
  canEditActivity,
  canEditCertification,
  canEditProject,
  canEditSharedProject,
  canManageDivisions,
  canManageOthers,
  canManageProducts,
  canManageSettings,
  canManageTenantRecords,
  canManageUsers,
  canReadCalendarOf,
  canRenameOrMergeMaster,
  canSetProductsOf,
} from "../../worker/policy";

function makeActor(role: Role, personnelId = "psn_self"): Actor {
  return {
    personnelId,
    userId: `usr_${personnelId}`,
    email: `${personnelId}@berca.co.id`,
    fullName: "Tes Pengguna",
    shortName: "Tes",
    role,
    isAdmin: role === "admin",
  };
}

function org(subordinateIds: string[] = []): OrgScope {
  return { reach: { kind: "ids", ids: subordinateIds }, subordinateIds };
}

const member: TenantRole = "member";

describe("matriks izin aplikasi", () => {
  it.each<[Role, boolean]>([
    ["staff", false],
    ["spv", false],
    ["manager", false],
    ["gm", false],
    ["admin", true],
  ])("%s: kelola user, settings, divisi, merge = %s", (role, expected) => {
    const actor = makeActor(role);
    expect(canManageUsers(actor)).toBe(expected);
    expect(canManageSettings(actor)).toBe(expected);
    expect(canManageDivisions(actor)).toBe(expected);
    expect(canRenameOrMergeMaster(actor)).toBe(expected);
  });

  it.each<[Role, boolean]>([
    ["staff", false],
    ["spv", false],
    ["manager", true],
    ["gm", true],
    ["admin", true],
  ])("%s Anggota: kelola produk Tenant = %s", (role, expected) => {
    const actor = makeActor(role);
    expect(canManageProducts(actor, member)).toBe(expected);
    expect(canManageTenantRecords(actor, member)).toBe(expected);
  });

  it("manager bukan Anggota tidak mengelola produk Tenant itu", () => {
    expect(canManageProducts(makeActor("manager"), "none")).toBe(false);
  });

  it("Admin_Tenant mengelola produk walaupun ber-role staff", () => {
    expect(canManageProducts(makeActor("staff"), "tenant_admin")).toBe(true);
  });
});

describe("matriks data bisnis per hierarki", () => {
  // spv → staff_a, staff_b; manager → spv (dan turunannya); staff_x tim lain.
  const cases: {
    name: string;
    actor: Actor;
    scope: OrgScope;
    own: boolean;
    subordinate: boolean;
    peer: boolean;
  }[] = [
    {
      name: "staff",
      actor: makeActor("staff", "staff_a"),
      scope: org(),
      own: true,
      subordinate: false,
      peer: false,
    },
    {
      name: "SPV",
      actor: makeActor("spv", "spv"),
      scope: org(["staff_a", "staff_b"]),
      own: true,
      subordinate: true,
      peer: false,
    },
    {
      name: "manager",
      actor: makeActor("manager", "mgr"),
      scope: org(["spv", "staff_a", "staff_b"]),
      own: true,
      subordinate: true,
      peer: false,
    },
    {
      name: "GM",
      actor: makeActor("gm", "gm"),
      scope: org(["mgr", "spv", "staff_a", "staff_b"]),
      own: true,
      subordinate: true,
      peer: false,
    },
  ];

  it.each(cases)("$name: sendiri/bawahan/tim lain", (c) => {
    const ownId = c.actor.personnelId;
    const check = (ownerId: string) => ({
      project: canEditProject(c.actor, member, c.scope, { ownerId }),
      activity: canEditActivity(c.actor, member, c.scope, {
        personnelId: ownerId,
      }),
      cert: canEditCertification(c.actor, [member], c.scope, {
        personnelId: ownerId,
      }),
      assign: canAssignOwner(c.actor, member, c.scope, ownerId),
    });
    const all = (value: boolean) => ({
      project: value,
      activity: value,
      cert: value,
      assign: value,
    });
    expect(check(ownId)).toEqual(all(c.own));
    expect(check("staff_b")).toEqual(all(c.subordinate));
    expect(check("staff_x")).toEqual(all(c.peer));
  });

  it("admin mengelola data siapa pun, juga di Tenant non-Anggota", () => {
    const actor = makeActor("admin");
    expect(canEditProject(actor, "none", org(), { ownerId: "staff_x" })).toBe(
      true,
    );
    expect(canAssignOwner(actor, "none", org(), "staff_x")).toBe(true);
    expect(canCreateInTenant(actor, "none")).toBe(true);
  });

  it("GM mengelola bawahan di departemen tempat ia bukan Anggota", () => {
    const actor = makeActor("gm", "gm");
    const scope = org(["staff_b"]);
    expect(canEditProject(actor, "none", scope, { ownerId: "staff_b" })).toBe(
      true,
    );
    expect(canCreateInTenant(actor, "none")).toBe(true);
  });

  it("SPV bukan Anggota Tenant data tidak bisa mengubah data bawahannya di sana", () => {
    const actor = makeActor("spv", "spv");
    expect(
      canEditProject(actor, "none", org(["staff_b"]), { ownerId: "staff_b" }),
    ).toBe(false);
    expect(canCreateInTenant(actor, "none")).toBe(false);
  });

  it("memilih pemilik lain hanya untuk yang punya bawahan atau admin", () => {
    expect(canManageOthers(makeActor("staff"), org())).toBe(false);
    expect(canManageOthers(makeActor("manager"), org())).toBe(false);
    expect(canManageOthers(makeActor("spv"), org(["staff_a"]))).toBe(true);
    expect(canManageOthers(makeActor("admin"), org())).toBe(true);
  });
});

describe("kalender dan mailbox", () => {
  const target = (personnelId: string, isAdmin = false) => ({
    personnelId,
    email: `${personnelId}@berca.co.id`,
    activeInSelection: true,
    isAdmin,
  });

  it("diri sendiri selalu boleh", () => {
    const actor = makeActor("staff", "staff_a");
    expect(canReadCalendarOf(actor, org(), target("staff_a"))).toBe(true);
  });

  it("atasan boleh bawahannya, tidak boleh orang lain", () => {
    const actor = makeActor("spv", "spv");
    const scope = org(["staff_a"]);
    expect(canReadCalendarOf(actor, scope, target("staff_a"))).toBe(true);
    expect(canReadCalendarOf(actor, scope, target("staff_x"))).toBe(false);
  });

  it("akun admin tidak bisa dibaca orang lain", () => {
    const actor = makeActor("gm", "gm");
    expect(canReadCalendarOf(actor, org(["adm"]), target("adm", true))).toBe(
      false,
    );
  });

  it("target di luar Tenant terpilih ditolak", () => {
    const actor = makeActor("spv", "spv");
    expect(
      canReadCalendarOf(actor, org(["staff_a"]), {
        ...target("staff_a"),
        activeInSelection: false,
      }),
    ).toBe(false);
  });
});

describe("produk self-service", () => {
  it("setiap Anggota boleh menambah produk; bukan Anggota hanya jika pengelola", () => {
    for (const role of ["staff", "spv", "manager", "gm"] as const) {
      expect(canAddProduct(makeActor(role), member)).toBe(true);
    }
    expect(canAddProduct(makeActor("staff"), "none")).toBe(false);
    expect(canAddProduct(makeActor("gm"), "none")).toBe(false);
    expect(canAddProduct(makeActor("admin"), "none")).toBe(true);
  });

  it("Anggota mengatur produknya sendiri; produk orang lain hanya pengelola", () => {
    const staff = makeActor("staff", "psn_self");
    expect(canSetProductsOf(staff, member, "psn_self")).toBe(true);
    expect(canSetProductsOf(staff, member, "psn_other")).toBe(false);
    expect(canSetProductsOf(staff, "none", "psn_self")).toBe(false);
    expect(canSetProductsOf(makeActor("spv"), member, "psn_other")).toBe(false);
    expect(canSetProductsOf(makeActor("manager"), member, "psn_other")).toBe(
      true,
    );
    expect(canSetProductsOf(makeActor("admin"), "none", "psn_other")).toBe(
      true,
    );
  });
});

describe("canEditSharedProject", () => {
  it("boleh jika actor pemilik atau atasan owner di salah satu divisi", () => {
    const ps = makeActor("staff", "psn_ps");
    const divisions = [
      { role: "none" as const, ownerId: "psn_tps" },
      { role: member, ownerId: "psn_ps" },
    ];
    expect(canEditSharedProject(ps, org(), divisions)).toBe(true);
    const spv = makeActor("spv", "psn_spv");
    expect(canEditSharedProject(spv, org(["psn_ps"]), divisions)).toBe(true);
  });

  it("ditolak jika divisi tempat actor menjadi owner bukan Tenant aksesnya", () => {
    const ps = makeActor("staff", "psn_ps");
    expect(
      canEditSharedProject(ps, org(), [
        { role: "none", ownerId: "psn_ps" },
        { role: member, ownerId: "psn_lain" },
      ]),
    ).toBe(false);
    expect(canEditSharedProject(ps, org(), [])).toBe(false);
  });

  it("admin selalu boleh", () => {
    expect(
      canEditSharedProject(makeActor("admin"), org(), [
        { role: "none", ownerId: "psn_x" },
      ]),
    ).toBe(true);
  });
});
