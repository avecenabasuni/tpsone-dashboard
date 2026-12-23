import { describe, expect, it } from "vitest";
import {
  projectCreateSchema,
  suggestionDecisionSchema,
} from "../../shared/schemas/project";
import type { RenewalDraft } from "../../shared/types";
import { renewalBody } from "../../src/lib/projects";

const draft: RenewalDraft = {
  renewal_of: "deal-1",
  tenant: { id: "ps", name: "PS 1" },
  owner: { id: "owner", full_name: "Owner", short_name: "O" },
  customer: { id: "customer", name: "Globex" },
  sales_person: { id: "sales", name: "Sales" },
  sales_division: { id: "division", code: "CI" },
  products: [
    { id: "p1", name: "Acme" },
    { id: "p2", name: "Umbra" },
  ],
  deal_type: "renewal",
  deal_value: 500,
  deal_currency: "USD",
  distributor: null,
  target_close_month: "2027-03",
};

describe("renewal dari saran", () => {
  it("draft yang disetujui lolos schema create", () => {
    const body = projectCreateSchema.parse(renewalBody(draft));
    expect(body).toMatchObject({
      renewal_of: "deal-1",
      tenant_id: "ps",
      owner_id: "owner",
      product_ids: ["p1", "p2"],
      deal_type: "renewal",
      deal_value: 500,
      deal_currency: "USD",
      target_close_month: "2027-03",
    });
  });

  it("tidak pernah bergabung ke deal divisi lain tanpa pilihan pengguna", () => {
    expect(renewalBody(draft).link).toBe("none");
  });

  it("tidak membawa data lama yang harus diisi ulang", () => {
    const body = renewalBody(draft);
    for (const field of ["license_end", "deal_reg", "notes", "stage_keys"]) {
      expect(body).not.toHaveProperty(field);
    }
  });
});

describe("keputusan saran", () => {
  it("hanya menerima boolean", () => {
    expect(
      suggestionDecisionSchema.safeParse({ dismissed: true }).success,
    ).toBe(true);
    expect(
      suggestionDecisionSchema.safeParse({ dismissed: "ya" }).success,
    ).toBe(false);
  });
});
