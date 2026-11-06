import { env } from "cloudflare:workers";
import { eq } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import { getDb, schema } from "../../worker/db/client";
import { createOwnedProject } from "../helpers/project-fixtures";
import { AUTH_WARMUP_TIMEOUT_MS, warmUpAuth } from "../helpers/warm-up-auth";

beforeAll(warmUpAuth, AUTH_WARMUP_TIMEOUT_MS);

/**
 * Database test kosong saat migrasi diterapkan, jadi UPDATE konversi di
 * migrasi 0015 tidak pernah menyentuh baris. Test ini menjalankan ulang
 * pernyataan UPDATE yang persis sama dari `TEST_MIGRATIONS` terhadap project
 * yang deal value-nya masih dalam rupiah.
 */
describe("migrasi 0015: deal value rupiah ke USD", () => {
  it("membagi nilai lama dengan kurs 16.500 dan membulatkan ke dolar terdekat", async () => {
    const migration = env.TEST_MIGRATIONS.find((m) =>
      m.name.startsWith("0015_"),
    );
    // Query dipecah per `;`, jadi komentar breakpoint ikut di depan query.
    const update = migration?.queries.find((q) =>
      q.includes("UPDATE `projects` SET `deal_value_usd`"),
    );
    expect(update).toBeDefined();

    const db = getDb(env);
    const cases = [
      { idr: 412_500_000, usd: 25_000 },
      { idr: 25_916_857_000, usd: 1_570_719 },
      { idr: 8_000, usd: 0 },
      { idr: 0, usd: 0 },
    ];
    const ids: string[] = [];
    for (const { idr } of cases) {
      const { project } = await createOwnedProject();
      await db
        .update(schema.projects)
        .set({ dealValueUsd: idr })
        .where(eq(schema.projects.id, project.id));
      ids.push(project.id);
    }

    await env.DB.prepare(update ?? "").run();

    for (const [index, { usd }] of cases.entries()) {
      const [row] = await db
        .select({ value: schema.projects.dealValueUsd })
        .from(schema.projects)
        .where(eq(schema.projects.id, ids[index] ?? ""));
      expect(row?.value).toBe(usd);
    }
  });
});
