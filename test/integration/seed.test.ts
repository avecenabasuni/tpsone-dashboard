import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import { getDb, schema } from "../../worker/db/client";

// Data seed dari migrasi (`0001` personnel, `0003` master data). Setiap test
// mulai dari database yang sudah dimigrasi ulang, jadi nilai di sini selalu
// nilai seed.
const db = () => getDb(env);

describe("seed master data (Requirement 4.1, 4.2)", () => {
  it("lima divisi dengan ID tetap dan name sama dengan code", async () => {
    const rows = await db().select().from(schema.salesDivisions);

    expect(rows.map((row) => row.id).sort()).toEqual([
      "div_ci",
      "div_cme",
      "div_eri",
      "div_fsi",
      "div_isd",
    ]);
    for (const row of rows) {
      expect(row.name).toBe(row.code);
      expect(row.active).toBe(true);
    }
  });

  it("tidak men-seed produk atau penugasan produk", async () => {
    expect(await db().select().from(schema.products)).toEqual([]);
    expect(await db().select().from(schema.personnelProducts)).toEqual([]);
  });

  it("settings default tersedia dengan nilai yang diharapkan", async () => {
    const rows = await db().select().from(schema.appSettings);
    const values = Object.fromEntries(
      rows.map((row) => [row.key, row.valueJson]),
    );

    expect(values).toEqual({
      ai_daily_limit: "50",
      ai_zdr_only: "false",
      stale_days: "14",
      poc_warn_days: "30",
      usd_idr_rate: "16500",
    });
  });

  it("dua akun awal tersedia: admin ber-role staff tanpa produk, dan manager", async () => {
    const rows = await db().select().from(schema.personnel);
    const admin = rows.find((row) => row.id === "psn_rizki_soeharto");
    const manager = rows.find((row) => row.id === "psn_rizki_ardiansyah");

    expect(rows).toHaveLength(2);
    expect(admin).toMatchObject({
      role: "staff",
      isAdmin: true,
      active: true,
      userId: null,
    });
    expect(manager).toMatchObject({ role: "manager", isAdmin: false });
  });
});
