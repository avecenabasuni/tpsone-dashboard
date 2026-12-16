import { describe, expect, it } from "vitest";
import type { Role } from "../../shared/org";
import type { PersonnelView } from "../../shared/types";
import {
  buildOrgTree,
  countDescendants,
  type OrgNode,
} from "../../src/lib/org-tree";

function person(
  id: string,
  role: Role,
  supervisorId: string | null,
  fullName = id,
): PersonnelView {
  return {
    id,
    email: `${id}@berca.co.id`,
    full_name: fullName,
    short_name: id,
    title: null,
    role,
    is_admin: role === "admin",
    supervisor_id: supervisorId,
    active: true,
    linked: true,
    memberships: [],
    product_ids: [],
    products: [],
    created_at: 0,
    updated_at: 0,
  };
}

const shape = (nodes: OrgNode[]): unknown =>
  nodes.map((node) => [node.person.id, shape(node.reports)]);

describe("buildOrgTree", () => {
  it("menyusun GM → manager → SPV → staff, urut jenjang lalu nama", () => {
    const tree = buildOrgTree([
      person("st_b", "staff", "spv", "Budi"),
      person("st_a", "staff", "spv", "Ani"),
      person("spv", "spv", "mgr"),
      person("st_c", "staff", "mgr"),
      person("mgr", "manager", "gm"),
      person("gm", "gm", null),
    ]);
    expect(shape(tree)).toEqual([
      [
        "gm",
        [
          [
            "mgr",
            [
              [
                "spv",
                [
                  ["st_a", []],
                  ["st_b", []],
                ],
              ],
              ["st_c", []],
            ],
          ],
        ],
      ],
    ]);
    expect(countDescendants(tree[0] as OrgNode)).toBe(5);
  });

  it("admin di luar jenjang ditampilkan paling akhir", () => {
    const tree = buildOrgTree([
      person("adm", "admin", null),
      person("gm", "gm", null),
    ]);
    expect(shape(tree)).toEqual([
      ["gm", []],
      ["adm", []],
    ]);
  });

  it("atasan yang tidak terlihat membuat bawahannya menjadi akar", () => {
    const tree = buildOrgTree([
      person("spv", "spv", "mgr_tersembunyi"),
      person("st", "staff", "spv"),
    ]);
    expect(shape(tree)).toEqual([["spv", [["st", []]]]]);
  });

  it("data siklus tetap tampil tanpa rekursi tanpa akhir", () => {
    const tree = buildOrgTree([
      person("a", "spv", "b"),
      person("b", "manager", "a"),
      person("root", "gm", null),
    ]);
    expect(shape(tree)).toEqual([
      ["root", []],
      ["b", [["a", []]]],
    ]);
  });
});
