import { describe, expect, it } from "vitest";
import type { ProductView, TenantAccessView } from "../../shared/types";
import { dealAssignment } from "../../src/lib/deal-assignment";

function team(id: string, division: "tps" | "ps"): TenantAccessView {
  return {
    id,
    name: id,
    division,
    role: "member",
    can_create: true,
    manage_products: false,
    add_products: false,
    manage_records: false,
  };
}
const tps = team("tps1", "tps"),
  other = team("tps2", "tps"),
  ps = team("ps1", "ps");
const teams = [tps, other, ps];
function product(
  tenant: TenantAccessView,
  id: string,
  brand = "cloud",
): ProductView {
  return {
    id,
    tenant,
    name: id,
    brand_key: brand,
    color: "#123456",
    active: true,
    created_at: 0,
    updated_at: 0,
  };
}
const products = [
  product(tps, "a"),
  product(other, "b"),
  product(ps, "c"),
  product(other, "d", "network"),
];
function staff(product_ids: string[], memberships = teams) {
  return {
    id: "owner",
    full_name: "Demo",
    active: true,
    role: "staff" as const,
    product_ids,
    memberships: memberships.map((tenant) => ({
      tenant,
      active: true,
      is_tenant_admin: false,
    })),
  };
}
describe("penugasan project baru", () => {
  it("memilih tim dari penugasan PIC dan menerjemahkan ID produk", () => {
    const result = dealAssignment(teams, products, [staff(["c"])], "owner", [
      "a",
    ]);
    expect(result.team).toEqual(ps);
    expect(result.productIds).toEqual(["c"]);
    expect(result.choices.map((p) => p.id)).toEqual(["a", "d"]);
  });
  it("tidak memilih tim pertama saat keanggotaan sama-sama valid", () => {
    const people = [staff(["a", "b"])];
    const result = dealAssignment(
      teams,
      products,
      people,
      "owner",
      ["a"],
      ps.id,
    );
    expect(result.options).toEqual([tps, other]);
    expect(result.team).toBeUndefined();
    expect(result.productIds).toEqual([]);
    expect(
      dealAssignment(teams, products, people, "owner", ["a"], other.id)
        .productIds,
    ).toEqual(["b"]);
  });
  it("memeriksa semua produk dan mempertahankan dukungan penugasan baru", () => {
    const result = dealAssignment(teams, products, [staff(["a"])], "owner", [
      "a",
      "d",
    ]);
    expect(result.team).toEqual(other);
    expect(result.productIds).toEqual(["b", "d"]);
  });
  it("menolak produk di luar lingkup, produk nonaktif, dan kombinasi lintas tim", () => {
    const more = [
      ...products,
      { ...product(tps, "off", "old"), active: false },
      product(tps, "e", "backup"),
    ];
    for (const ids of [["c"], ["off"], ["d", "e"]]) {
      expect(
        dealAssignment([tps, other], more, [staff(["a"])], "owner", ids)
          .compatible,
      ).toEqual([]);
    }
  });
  it("mengabaikan PIC nonaktif dan keanggotaan yang dicabut", () => {
    const person = staff(["a"], [tps]);
    for (const invalid of [
      { ...person, active: false },
      {
        ...person,
        memberships: [{ tenant: tps, active: false, is_tenant_admin: false }],
      },
    ]) {
      expect(
        dealAssignment(teams, products, [invalid], "owner", ["a"]).team,
      ).toBeUndefined();
    }
  });
  it("tidak menukar alias di dalam tim atau produk tanpa kunci brand", () => {
    const items = [
      ...products,
      product(tps, "alias"),
      product(other, "unknown", ""),
    ];
    const result = dealAssignment(
      teams,
      items,
      [staff(["alias", "unknown"])],
      "owner",
      ["a"],
    );
    expect(result.productIds).toEqual(["a"]);
    expect(result.choices).toHaveLength(items.length);
  });
});
