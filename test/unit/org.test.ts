import { describe, expect, it } from "vitest";
import {
  canSupervise,
  computeOrgReach,
  descendantsOf,
  type OrgNode,
  reachIncludes,
} from "../../shared/org";

// GM → 2 manager → SPV → staff, plus satu admin di luar jenjang.
const nodes: OrgNode[] = [
  { id: "gm", supervisorId: null, role: "gm" },
  { id: "m1", supervisorId: "gm", role: "manager" },
  { id: "m2", supervisorId: "gm", role: "manager" },
  { id: "s1", supervisorId: "m1", role: "spv" },
  { id: "st1", supervisorId: "s1", role: "staff" },
  { id: "st2", supervisorId: "s1", role: "staff" },
  { id: "st3", supervisorId: "m2", role: "staff" },
  { id: "adm", supervisorId: null, role: "admin" },
];

describe("descendantsOf", () => {
  it("mengambil bawahan langsung dan tidak langsung", () => {
    expect(descendantsOf("m1", nodes).sort()).toEqual(["s1", "st1", "st2"]);
    expect(descendantsOf("st1", nodes)).toEqual([]);
  });

  it("aman terhadap siklus data", () => {
    const cyclic: OrgNode[] = [
      { id: "a", supervisorId: "b", role: "spv" },
      { id: "b", supervisorId: "a", role: "manager" },
    ];
    expect(descendantsOf("a", cyclic)).toEqual(["b"]);
  });
});

describe("computeOrgReach", () => {
  it("staff hanya dirinya sendiri", () => {
    const reach = computeOrgReach({ id: "st1", role: "staff" }, nodes);
    expect(reachIncludes(reach, "st1")).toBe(true);
    expect(reachIncludes(reach, "st2")).toBe(false);
  });

  it("SPV menjangkau timnya, bukan tim lain", () => {
    const reach = computeOrgReach({ id: "s1", role: "spv" }, nodes);
    expect(["s1", "st1", "st2"].every((id) => reachIncludes(reach, id))).toBe(
      true,
    );
    expect(reachIncludes(reach, "st3")).toBe(false);
    expect(reachIncludes(reach, "m1")).toBe(false);
  });

  it("manager menjangkau semua di bawahnya", () => {
    const reach = computeOrgReach({ id: "m1", role: "manager" }, nodes);
    expect(reachIncludes(reach, "st1")).toBe(true);
    expect(reachIncludes(reach, "st3")).toBe(false);
  });

  it("GM menjangkau semua kecuali admin", () => {
    const reach = computeOrgReach({ id: "gm", role: "gm" }, nodes);
    expect(reachIncludes(reach, "st3")).toBe(true);
    expect(reachIncludes(reach, "adm")).toBe(false);
  });

  it("admin menjangkau semua", () => {
    const reach = computeOrgReach({ id: "adm", role: "admin" }, nodes);
    expect(reachIncludes(reach, "adm")).toBe(true);
    expect(reachIncludes(reach, "st1")).toBe(true);
  });
});

describe("canSupervise", () => {
  it("atasan harus berjenjang lebih tinggi dan bukan admin", () => {
    expect(canSupervise("spv", "staff")).toBe(true);
    expect(canSupervise("manager", "staff")).toBe(true);
    expect(canSupervise("staff", "staff")).toBe(false);
    expect(canSupervise("spv", "manager")).toBe(false);
    expect(canSupervise("admin", "staff")).toBe(false);
    expect(canSupervise("gm", "admin")).toBe(false);
  });
});
