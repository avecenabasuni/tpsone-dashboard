import { describe, expect, it } from "vitest";
import {
  divisionCreateSchema,
  divisionUpdateSchema,
} from "../../shared/schemas/division";
import {
  DEFAULT_PRODUCT_COLOR,
  productCreateSchema,
  productListQuerySchema,
  productUpdateSchema,
} from "../../shared/schemas/product";

describe("productCreateSchema", () => {
  it("warna default #64748b dan nama dirapikan", () => {
    const result = productCreateSchema.safeParse({ name: "  Veeam  " });
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data).toEqual({
        name: "Veeam",
        color: DEFAULT_PRODUCT_COLOR,
      });
    }
  });

  it("nama kosong dan lebih dari 80 karakter ditolak", () => {
    expect(productCreateSchema.safeParse({ name: "   " }).success).toBe(false);
    expect(
      productCreateSchema.safeParse({ name: "x".repeat(81) }).success,
    ).toBe(false);
  });

  it("warna harus hex #rrggbb", () => {
    expect(
      productCreateSchema.safeParse({ name: "A", color: "#abc" }).success,
    ).toBe(false);
    expect(
      productCreateSchema.safeParse({ name: "A", color: "red" }).success,
    ).toBe(false);
    const result = productCreateSchema.safeParse({
      name: "A",
      color: "#ABCDEF",
    });
    expect(result.success && result.data.color).toBe("#abcdef");
  });
});

describe("productUpdateSchema dan productListQuerySchema", () => {
  it("body kosong ditolak", () => {
    expect(productUpdateSchema.safeParse({}).success).toBe(false);
  });

  it("active=1 menjadi true, tanpa parameter menjadi false", () => {
    const on = productListQuerySchema.parse({ active: "1" });
    const none = productListQuerySchema.parse({});
    expect(on.active).toBe(true);
    expect(none.active).toBe(false);
  });
});

describe("divisionCreateSchema dan divisionUpdateSchema", () => {
  it("kode dinormalisasi ke huruf besar", () => {
    const result = divisionCreateSchema.safeParse({
      code: " pm ",
      name: "Pemasaran",
    });
    expect(result.success && result.data.code).toBe("PM");
  });

  it("kode dengan simbol ditolak", () => {
    expect(
      divisionCreateSchema.safeParse({ code: "ERI-X", name: "Salah" }).success,
    ).toBe(false);
  });

  it("update tanpa field ditolak", () => {
    expect(divisionUpdateSchema.safeParse({}).success).toBe(false);
  });
});
