import { env } from "cloudflare:workers";
import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { getDb, schema } from "../../worker/db/client";

// Memverifikasi setup test (`test/setup/apply-migrations.ts`): migrasi di
// folder `migrations/` yang sama dengan produksi diterapkan, dan data tidak
// bocor antar test (Requirement 15.4).
describe("setup database test", () => {
  it("menerapkan migrasi schema dan seed personnel", async () => {
    const rows = await getDb(env).select().from(schema.personnel);
    const byEmail = new Map(rows.map((row) => [row.email, row]));

    expect(byEmail.get("rizki.soeharto@berca.co.id")).toMatchObject({
      role: "admin",
      isAdmin: true,
      active: true,
    });
    expect(byEmail.get("rizki.ardiansyah@berca.co.id")).toMatchObject({
      role: "manager",
      isAdmin: false,
      active: true,
    });
  });

  // Dua test berikut harus berurutan: yang pertama menulis, yang kedua
  // memastikan tulisan itu sudah hilang.
  it("menulis data ke D1", async () => {
    await getDb(env).insert(schema.personnel).values({
      id: "psn_isolation_marker",
      email: "marker@berca.co.id",
      fullName: "Marker",
      shortName: "Marker",
      role: "staff",
    });

    const rows = await getDb(env)
      .select()
      .from(schema.personnel)
      .where(eq(schema.personnel.id, "psn_isolation_marker"));
    expect(rows).toHaveLength(1);
  });

  it("memulai test berikutnya dari database bersih", async () => {
    const rows = await getDb(env)
      .select()
      .from(schema.personnel)
      .where(eq(schema.personnel.id, "psn_isolation_marker"));

    expect(rows).toHaveLength(0);
    expect(await getDb(env).select().from(schema.personnel)).toHaveLength(2);
  });
});
