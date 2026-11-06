import { describe, expect, it } from "vitest";
import { queryKeys } from "../../src/lib/query-keys";

// Combobox form project menyimpan `EntityOption` ({ label, normalized }),
// sedangkan Settings > Master Data menyimpan `MasterRow` ({ name }). Jika key
// keduanya sama, cache satu halaman terbaca oleh halaman lain dan combobox
// crash di `normalizeName(undefined)` ("Halaman gagal dimuat" di Funnel).
describe("queryKeys customer dan sales", () => {
  it("key opsi combobox customer berbeda dari key daftar master", () => {
    for (const q of ["", "bukit"]) {
      expect(queryKeys.customers.options(q)).not.toEqual(
        queryKeys.customers.search(q),
      );
    }
  });

  it("key opsi combobox sales berbeda dari key daftar master", () => {
    for (const q of ["", "andi"]) {
      expect(queryKeys.salesPeople.options(q, undefined)).not.toEqual(
        queryKeys.salesPeople.search(q),
      );
      expect(queryKeys.salesPeople.options(q, "div_1")).not.toEqual(
        queryKeys.salesPeople.search(q),
      );
    }
  });

  it("key opsi tetap di bawah prefix `all` supaya ikut di-invalidate", () => {
    expect(queryKeys.customers.options("x").slice(0, 1)).toEqual([
      ...queryKeys.customers.all,
    ]);
    expect(queryKeys.salesPeople.options("x", "d").slice(0, 1)).toEqual([
      ...queryKeys.salesPeople.all,
    ]);
  });
});
