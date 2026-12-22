import { describe, expect, it } from "vitest";
import { brandKey, findByBrand, knownAliases } from "../../shared/brands";
import { EXPORT_HEADERS, exportRows } from "../../shared/project-export";
import { columnForHeader } from "../../shared/project-import";
import { projectUpdateSchema } from "../../shared/schemas/project";
import type { ProjectView } from "../../shared/types";

describe("alias VMware", () => {
  it("VMware by Broadcom adalah brand yang sama", () => {
    expect(knownAliases("VMWARE")).toEqual(["VMware by Broadcom"]);
    const target = { product_name: "VMWARE", aliases: knownAliases("VMWARE") };
    expect(findByBrand([target], "vmware by broadcom")).toBe(target);
    expect(brandKey("VMware by Broadcom")).not.toBe(brandKey("VMWARE"));
  });
});

describe("lisensi berakhir", () => {
  it("tanggal opsional yang harus ada di kalender", () => {
    const parse = (license_end: unknown) =>
      projectUpdateSchema.safeParse({ license_end }).success;
    expect(parse("2027-03-31")).toBe(true);
    expect(parse(null)).toBe(true);
    expect(parse("2027-02-30")).toBe(false);
    expect(parse("31/03/2027")).toBe(false);
  });

  it("dikenali saat import", () => {
    expect(columnForHeader("Lisensi berakhir")).toBe("license_end");
    expect(columnForHeader("License Expiry")).toBe("license_end");
  });

  it("ikut di kolom export", () => {
    expect(EXPORT_HEADERS.at(-1)).toBe("Lisensi berakhir");
    const project = {
      customer: { name: "Acme" },
      owner: { full_name: "Owner", short_name: "O" },
      tenant: { name: "Team A" },
      divisions: [],
      products: [],
      funnel_status: "in_funnel",
      priority: "low",
      poc_decision: "reject",
      current_stage: null,
      license_end: "2027-03-31",
    } as unknown as ProjectView;
    expect(exportRows([project])[0]?.at(-1)).toBe("2027-03-31");
  });
});
