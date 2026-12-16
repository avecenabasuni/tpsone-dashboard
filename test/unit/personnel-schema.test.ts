import { describe, expect, it } from "vitest";
import {
  personnelCreateSchema,
  personnelUpdateSchema,
} from "../../shared/schemas/personnel";

const STAFF_MESSAGE = "Staff wajib memegang minimal 1 produk.";

const baseCreate = {
  full_name: "Sandika Virgo",
  short_name: "Virgo",
  email: "virgo@berca.co.id",
};

describe("personnelCreateSchema", () => {
  it("staff tanpa produk ditolak dengan pesan pada product_ids", () => {
    const result = personnelCreateSchema.safeParse({
      ...baseCreate,
      role: "staff",
      tenant_id: "tnt_tps1",
      product_ids: [],
    });

    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.error.issues).toContainEqual(
        expect.objectContaining({
          path: ["product_ids"],
          message: STAFF_MESSAGE,
        }),
      );
    }
  });

  it("staff yang tidak mengirim product_ids juga ditolak", () => {
    const result = personnelCreateSchema.safeParse({
      ...baseCreate,
      role: "staff",
      tenant_id: "tnt_tps1",
    });
    expect(result.success).toBe(false);
  });

  it("manager tanpa produk lolos", () => {
    const result = personnelCreateSchema.safeParse({
      ...baseCreate,
      role: "manager",
      product_ids: [],
    });
    expect(result.success).toBe(true);
  });

  it("email di luar @berca.co.id ditolak", () => {
    const result = personnelCreateSchema.safeParse({
      ...baseCreate,
      email: "virgo@gmail.com",
      role: "manager",
    });

    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.error.issues[0]?.path).toEqual(["email"]);
    }
  });

  it("domain yang hanya diawali berca.co.id ditolak", () => {
    const result = personnelCreateSchema.safeParse({
      ...baseCreate,
      email: "virgo@berca.co.id.evil.example",
      role: "manager",
    });
    expect(result.success).toBe(false);
  });

  it("email dengan spasi dan huruf besar dinormalisasi, bukan ditolak", () => {
    const result = personnelCreateSchema.safeParse({
      ...baseCreate,
      email: " Foo@Berca.co.id ",
      role: "manager",
    });

    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.email).toBe("foo@berca.co.id");
    }
  });

  it("product_ids yang duplikat disederhanakan menjadi satu", () => {
    const result = personnelCreateSchema.safeParse({
      ...baseCreate,
      role: "staff",
      product_ids: ["prd_a", "prd_a", "prd_b"],
    });

    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.product_ids).toEqual(["prd_a", "prd_b"]);
    }
  });

  it("supervisor_id default null dan title kosong disimpan sebagai null", () => {
    const result = personnelCreateSchema.safeParse({
      ...baseCreate,
      role: "manager",
      title: "   ",
    });

    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.supervisor_id).toBeNull();
      expect(result.data.title).toBeNull();
    }
  });

  it.each(["staff", "spv", "manager", "gm", "admin"])(
    "role %s diterima",
    (role) => {
      const result = personnelCreateSchema.safeParse({ ...baseCreate, role });
      expect(result.success).toBe(true);
    },
  );

  it("role di luar jenjang ditolak", () => {
    const result = personnelCreateSchema.safeParse({
      ...baseCreate,
      role: "director",
    });
    expect(result.success).toBe(false);
  });
});

describe("personnelUpdateSchema", () => {
  it("product_ids ditolak dan diarahkan ke endpoint penugasan produk", () => {
    const result = personnelUpdateSchema.safeParse({
      product_ids: ["prd_a"],
    });

    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.error.issues[0]?.message).toContain("/products");
    }
  });

  it("body kosong ditolak", () => {
    expect(personnelUpdateSchema.safeParse({}).success).toBe(false);
  });

  it("satu field saja sudah cukup", () => {
    expect(
      personnelUpdateSchema.safeParse({ full_name: "Nama Baru" }).success,
    ).toBe(true);
  });
});
