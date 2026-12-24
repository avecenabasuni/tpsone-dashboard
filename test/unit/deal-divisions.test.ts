import { describe, expect, it } from "vitest";
import { teamBodySchema, tenantBodySchema } from "../../shared/schemas/tenant";
import type { MeResponse, TenantAccessView } from "../../shared/types";
import { visibleNavItems } from "../../src/components/app-nav";
import { creatableTenants } from "../../src/lib/tenant-create";

const team = (
  id: string,
  division: TenantAccessView["division"],
): TenantAccessView => ({
  id,
  name: id,
  division,
  role: "tenant_admin",
  manage_records: true,
  manage_products: true,
  add_products: true,
  can_create: true,
});

function me(...access: TenantAccessView[]) {
  return {
    permissions: {},
    tenants: { access, selected: access.map(({ id }) => id) },
  } as unknown as MeResponse;
}

const labels = (user: MeResponse) =>
  visibleNavItems(user).map((item) => item.label);

describe("Marketing tidak memegang deal", () => {
  it("tidak bisa dipilih untuk deal, tapi bisa untuk aktivitas", () => {
    const user = me(team("ps1", "ps"), team("mkt", "marketing"));
    const names = (flag: "deals" | "can_create") =>
      creatableTenants(user, flag).map((option) => option.id);
    expect(names("deals")).toEqual(["ps1"]);
    expect(names("can_create")).toEqual(["ps1", "mkt"]);
  });

  it("menu deal hanya hilang bila orangnya cuma di Marketing", () => {
    expect(labels(me(team("mkt", "marketing")))).not.toContain("Funnel");
    expect(labels(me(team("mkt", "marketing")))).toContain("Hoshin Plan");
    expect(labels(me(team("mkt", "marketing"), team("t", "tps")))).toContain(
      "Funnel",
    );
    expect(labels(me())).toContain("Funnel");
  });

  it("divisi Marketing hanya dikenal form tim, bukan divisi deal", () => {
    const body = { name: "Marketing", division: "marketing" };
    expect(teamBodySchema.safeParse(body).success).toBe(true);
    expect(tenantBodySchema.safeParse(body).success).toBe(false);
  });
});
