import { describe, expect, it } from "vitest";
import type { ProjectService } from "../../shared/types";
import {
  type ServiceInput,
  serviceChanges,
} from "../../src/lib/funnel-renewals";

const principal: ServiceInput = {
  key: "p",
  kind: "principal",
  product: "a",
  end: "2027-12-31",
  amount: 1000,
};
const jsl: ServiceInput = {
  ...principal,
  key: "j",
  kind: "jsl",
  end: "2028-06-30",
  amount: 200,
};
const contract: ProjectService = {
  id: "p",
  revision: 3,
  kind: "principal",
  product: "Produk",
  product_id: "a",
  pending: true,
  ends_on: principal.end,
  starts_on: null,
  contract_number: null,
  full_value: true,
  amount: 1000,
  initial: false,
  locked: false,
};
describe("Layanan di Funnel", () => {
  it.each(["license", "subscription", "managed_services", "other"] as const)(
    "menyimpan %s dengan periode dan catatan",
    (kind) => {
      const service = {
        ...principal,
        kind,
        start: "2027-01-01",
        notes: " 100 user ",
        number: " ABC ",
      };
      const result = serviceChanges([], { services: [service] }, 1400, "", [
        "a",
      ]);
      expect(result.fields?.renewal_services).toEqual([
        {
          kind,
          product_id: "a",
          amount: 1000,
          starts_on: service.start,
          ends_on: service.end,
          notes: "100 user",
          contract_number: "ABC",
        },
      ]);
      expect(result.fields?.license_end).toBe(
        kind === "license" || kind === "subscription" ? service.end : undefined,
      );
      expect(
        serviceChanges(
          [],
          { services: [{ ...service, start: "2028-01-01" }] },
          1400,
          "",
          ["a"],
        ).field,
      ).toBe("pf-service-p-end");
    },
  );
  it.each(["jsl", "managed_services", "other"] as const)(
    "memisahkan periode %s dari tanggal lisensi",
    (kind) => {
      const item = { ...contract, kind };
      expect(serviceChanges([item], {}, 1400, jsl.end, []).field).toBe(
        "pf-term-p-end",
      );
      expect(
        serviceChanges(
          [item],
          { terms: { p: { later: true } } },
          1400,
          jsl.end,
          [],
        ).fields,
      ).not.toHaveProperty("license_end");
      expect(
        serviceChanges(
          [{ ...item, pending: false }],
          { terms: { p: { end: jsl.end, reason: "Adendum" } } },
          1400,
          item.ends_on,
          [],
        ).fields,
      ).not.toHaveProperty("license_end");
    },
  );
  it("tidak mengklasifikasikan project hanya karena ada tanggal lisensi", () => {
    expect(serviceChanges([], {}, 1400, principal.end, ["a"]).fields).toEqual(
      {},
    );
  });
  it("memisahkan dua layanan dan menyisakan biaya sekali beli", () => {
    expect(
      serviceChanges([], { services: [principal, jsl] }, 1400, "", ["a"])
        .fields,
    ).toEqual({
      renewal_services: [
        {
          kind: "principal",
          product_id: "a",
          ends_on: principal.end,
          amount: 1000,
        },
        { kind: "jsl", product_id: "a", ends_on: jsl.end, amount: 200 },
      ],
    });
  });
  it("menolak kelebihan alokasi, duplikat, dan produk yang sudah dilepas", () => {
    expect(
      serviceChanges([], { services: [principal, jsl] }, 1199, "", ["a"]).error,
    ).toMatch(/melebihi/);
    expect(
      serviceChanges([], { services: [principal, principal] }, 2000, "", ["a"])
        .error,
    ).toMatch(/sudah dipilih/);
    expect(
      serviceChanges([], { services: [principal] }, 1000, "", ["b"]).error,
    ).toMatch(/produk/);
  });
  it("memulai periode berikutnya sehari setelah periode lama dan mengikuti nilai deal tunggal yang disetujui", () => {
    expect(
      serviceChanges(
        [contract],
        { terms: { p: { end: "2029-12-31" } } },
        1400,
        "",
        [],
      ).fields,
    ).toEqual({
      license_end: "2029-12-31",
      renewal_periods: [
        {
          id: "p",
          revision: 3,
          starts_on: "2028-01-01",
          ends_on: "2029-12-31",
          amount: 1400,
        },
      ],
    });
  });
  it("menunda satu layanan tanpa memindahkan periode lainnya atau menggandakan nominal", () => {
    const second = { ...contract, id: "j", kind: "jsl" as const };
    expect(
      serviceChanges(
        [contract, second],
        {
          terms: {
            p: { start: "2028-02-01", end: jsl.end },
            j: { later: true },
          },
        },
        1400,
        "",
        [],
      ).fields,
    ).toEqual({
      renewal_periods: [
        {
          id: "p",
          revision: 3,
          starts_on: "2028-02-01",
          ends_on: jsl.end,
          amount: null,
        },
      ],
    });
    expect(
      serviceChanges(
        [contract],
        { terms: { p: { later: true } } },
        1400,
        jsl.end,
        [],
      ).fields,
    ).toEqual({ license_end: null });
  });
  it("menolak tanggal tumpang tindih dan membedakan nilai nol dari nilai kosong", () => {
    expect(
      serviceChanges(
        [contract],
        { terms: { p: { start: principal.end, end: jsl.end } } },
        1400,
        "",
        [],
      ).error,
    ).toMatch(/tanggal/);
    expect(
      serviceChanges(
        [contract],
        { terms: { p: { end: jsl.end, amount: 0 } } },
        1400,
        "",
        [],
      ).fields?.renewal_periods?.[0]?.amount,
    ).toBe(0);
  });
  it("mengharuskan alasan koreksi dan mempertahankan nominal yang tidak diubah", () => {
    const saved = { ...contract, pending: false };
    expect(serviceChanges([saved], {}, 1400, "", []).fields).toEqual({});
    expect(
      serviceChanges([saved], { terms: { p: { end: jsl.end } } }, 1400, "", [])
        .error,
    ).toMatch(/alasan/);
    expect(
      serviceChanges(
        [saved],
        { terms: { p: { reason: "Adendum", end: jsl.end } } },
        1400,
        "",
        [],
      ).fields?.renewal_periods,
    ).toEqual([
      {
        id: "p",
        revision: 3,
        reason: "Adendum",
        ends_on: jsl.end,
        amount: 1000,
      },
    ]);
  });
});
