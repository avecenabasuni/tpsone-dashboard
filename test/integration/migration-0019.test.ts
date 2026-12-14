import { env } from "cloudflare:workers";
import { eq } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import { getDb, schema } from "../../worker/db/client";
import { createOwnedProject } from "../helpers/project-fixtures";
import { AUTH_WARMUP_TIMEOUT_MS, warmUpAuth } from "../helpers/warm-up-auth";

beforeAll(warmUpAuth, AUTH_WARMUP_TIMEOUT_MS);

/**
 * Database test kosong saat migrasi diterapkan, jadi UPDATE dan DELETE di
 * migrasi 0019 tidak pernah menyentuh baris. Test ini menjalankan ulang
 * pernyataan yang persis sama dari `TEST_MIGRATIONS`.
 */
function migrationQuery(fragment: string): string {
  const migration = env.TEST_MIGRATIONS.find((m) => m.name.startsWith("0019_"));
  // Query dipecah per `;`, jadi komentar breakpoint ikut di depan query.
  const query = migration?.queries.find((q) => q.includes(fragment));
  expect(query).toBeDefined();
  return query ?? "";
}

describe("migrasi 0019: deal value Rupiah atau USD", () => {
  it("project lama diset USD tanpa mengubah nilai deal", async () => {
    const update = migrationQuery("UPDATE `projects` SET `deal_currency`");
    const db = getDb(env);
    const { project } = await createOwnedProject({
      body: { deal_value: 25_000 },
    });
    await db
      .update(schema.projects)
      .set({ dealCurrency: "IDR" })
      .where(eq(schema.projects.id, project.id));

    await env.DB.prepare(update).run();

    const [row] = await db
      .select({
        value: schema.projects.dealValue,
        currency: schema.projects.dealCurrency,
      })
      .from(schema.projects)
      .where(eq(schema.projects.id, project.id));
    expect(row).toEqual({ value: 25_000, currency: "USD" });
  });

  it("baris usd_idr_rate dihapus, setting lain tetap", async () => {
    const remove = migrationQuery("DELETE FROM `app_settings`");
    const db = getDb(env);
    await db
      .insert(schema.appSettings)
      .values({ key: "usd_idr_rate", valueJson: "16500", updatedAt: 1 });

    await env.DB.prepare(remove).run();

    const keys = (
      await db.select({ key: schema.appSettings.key }).from(schema.appSettings)
    ).map((row) => row.key);
    expect(keys).not.toContain("usd_idr_rate");
    expect(keys).toContain("stale_days");
  });
});
