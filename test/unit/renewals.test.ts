import { describe, expect, it } from "vitest";
import {
  availableColumns,
  columnValue,
  compact,
  exportTable,
} from "../../src/lib/renewal-columns";
import {
  activeAmounts,
  type Contract,
  expiry,
  renewalReportSelection,
} from "../../src/lib/renewals";

describe("Kolom Renewals", () => {
  const item: Contract = {
    id: "1",
    customer: "Bank",
    product: "Datadog",
    owner: "PS",
    owner_id: "p",
    kind: "subscription",
    amount: 0,
    currency: "USD",
    status: "pending",
    can_edit: true,
    starts_on: null,
    ends_on: "2028-03-01",
    next_start: null,
    next_end: null,
  };
  it("mempertahankan rasio periode saat status menyaring daftar dan ekspor", () => {
    const periods = (["renewed", "renewed", "stopped", "pending"] as const).map(
      (status, index) => ({ ...item, status, id: String(index) }),
    );
    for (const [status, count] of [
      ["all", 4],
      ["renewed", 2],
      ["pending", 1],
      ["in_progress", 0],
    ] as const) {
      const result = renewalReportSelection(periods, status);
      expect(result).toMatchObject({ renewed: 2, total: 4 });
      expect(result.rows).toHaveLength(count);
      expect(
        result.rows.every((r) => status === "all" || r.status === status),
      ).toBe(true);
    }
    expect(renewalReportSelection([], "all")).toEqual({
      rows: [],
      total: 0,
      renewed: 0,
    });
  });
  it("memisahkan produk dan customer serta membedakan nol dari nominal kosong", () => {
    const ids = availableColumns(true)
      .filter((c) => !compact.includes(c.id))
      .map((c) => c.id);
    expect(ids).toEqual([
      "product",
      "kind",
      "amount",
      "starts_on",
      "ends_on",
      "remaining",
      "status",
    ]);
    const [headers, row] = exportTable([item], ids);
    expect(headers).toContain("Customer");
    expect(headers).not.toContain("Nomor Kontrak");
    expect(row).toEqual([
      null,
      "PS",
      "Bank",
      null,
      "Datadog",
      "Subscription",
      0,
      "USD",
      null,
      "2028-03-01",
      expect.any(String),
      "Belum Diproses",
    ]);
    expect(columnValue({ ...item, status: "renewed" }, "remaining")).toBeNull();
  });
  it("mengecualikan kolom komersial dari tampilan terbatas", () => {
    const ids = availableColumns(false).map((c) => c.id);
    for (const key of [
      "amount",
      "contract_number",
      "sales_person",
      "sales_division",
      "team",
      "distributor",
      "quotation_sent_on",
    ])
      expect(ids).not.toContain(key);
  });
});

describe("ringkasan Renewals", () => {
  it("memisahkan mata uang dan nilai yang belum diisi", () => {
    expect(
      activeAmounts([
        { kind: "principal", currency: "IDR", amount: 1200000000, unknown: 0 },
        { kind: "jsl", currency: "IDR", amount: 200000000, unknown: 1 },
        { kind: "jsl", currency: "USD", amount: null, unknown: 2 },
      ]),
    ).toEqual([
      { currency: "IDR", amount: 1400000000, unknown: 1 },
      { currency: "USD", amount: null, unknown: 2 },
    ]);
    expect(
      activeAmounts([
        { kind: "principal", currency: "IDR", amount: 0, unknown: 0 },
      ]),
    ).toEqual([{ currency: "IDR", amount: 0, unknown: 0 }]);
    expect(activeAmounts([])).toEqual([]);
  });
  it.each([
    ["2027-12-30", "1 hari lalu", true],
    ["2027-12-31", "Hari ini", true],
    ["2028-01-30", "30 hari lagi", true],
    ["2028-01-31", "31 hari lagi", false],
  ] as const)("menghitung selisih tanggal %s", (date, label, urgent) => {
    expect(expiry(date, "2027-12-31")).toEqual({
      label,
      urgent,
      overdue: date < "2027-12-31",
    });
  });
});
