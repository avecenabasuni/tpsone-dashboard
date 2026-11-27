// Test migrasi 0018 (multi-tenant) terhadap D1 kosong khusus test.
//
// Langkah: terapkan 0000 sampai 0017, isi fixture kaya, catat jumlah baris,
// terapkan 0018, lalu periksa hasilnya (Req 18.1 sampai 18.6 dan 18.10).
// Bagian angka laporan ditambahkan di multi-tenant task 12.3.
import { applyD1Migrations } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import {
  auditRows,
  FIXTURE_TABLES,
  fixtureStatements,
  personnelRows,
  suggestionRows,
  TENANT_AUDIT_ENTITIES,
} from "../fixtures/migration-0018";

const db = () => env.MIGRATION_TEST_DB;

const TENANT_TABLES = [
  "products",
  "personnel_products",
  "projects",
  "project_products",
  "project_stages",
  "activities",
  "evidence",
] as const;

const COUNTED_TABLES = [
  ...TENANT_TABLES,
  "personnel",
  "customers",
  "certifications",
  "audit_log",
  "suggestions",
] as const;

async function count(table: string, where = "1 = 1"): Promise<number> {
  const row = await db()
    .prepare(`SELECT count(*) AS n FROM \`${table}\` WHERE ${where}`)
    .first<{ n: number }>();
  return row?.n ?? -1;
}

async function countAll(): Promise<Record<string, number>> {
  const result: Record<string, number> = {};
  for (const table of COUNTED_TABLES) {
    result[table] = await count(table);
  }
  return result;
}

async function indexNames(table: string): Promise<string[]> {
  const { results } = await db()
    .prepare(
      "SELECT name FROM sqlite_master WHERE type = 'index' AND tbl_name = ?",
    )
    .bind(table)
    .all<{ name: string }>();
  return results.map((row) => row.name);
}

const before0018 = () => env.TEST_MIGRATIONS.filter((m) => m.name < "0018_");
const only0018 = () =>
  env.TEST_MIGRATIONS.filter((m) => m.name.startsWith("0018_"));

let countsBefore: Record<string, number>;
let adminBefore: { id: string; is_admin: number }[];

beforeEach(async () => {
  expect(only0018()).toHaveLength(1);
  await applyD1Migrations(db(), before0018());
  await db().batch(fixtureStatements(db()));
  countsBefore = await countAll();
  adminBefore = (
    await db()
      .prepare("SELECT id, is_admin FROM personnel ORDER BY id")
      .all<{ id: string; is_admin: number }>()
  ).results;
  await applyD1Migrations(db(), only0018());
});

describe("migrasi 0018: data lama masuk ke Tenant_Pertama", () => {
  it("fixture terisi sebelum migrasi (seed 0001 + personnel tambahan)", () => {
    for (const [table, rows] of FIXTURE_TABLES) {
      if (table === "personnel") {
        expect(countsBefore.personnel).toBe(rows.length + 2);
      } else {
        expect(countsBefore[table]).toBe(rows.length);
      }
    }
  });

  it("membuat Tenant 'TPS 1' aktif dengan id tnt_tps1 (Req 18.1)", async () => {
    const { results } = await db()
      .prepare("SELECT id, name, status, archived_at FROM tenants")
      .all();
    expect(results).toEqual([
      { id: "tnt_tps1", name: "TPS 1", status: "active", archived_at: null },
    ]);
  });

  it("jumlah baris tetap dan setiap baris 7 tabel ber-tenant_id tnt_tps1 (Req 18.2, 18.6)", async () => {
    expect(await countAll()).toEqual(countsBefore);
    for (const table of TENANT_TABLES) {
      expect(await count(table, "tenant_id IS NULL")).toBe(0);
      expect(await count(table, "tenant_id = 'tnt_tps1'")).toBe(
        countsBefore[table],
      );
    }
  });

  it("setiap personnel punya tepat satu keanggotaan TPS 1 dengan active sama (Req 18.3, 18.10)", async () => {
    expect(await count("tenant_members")).toBe(countsBefore.personnel);
    const { results } = await db()
      .prepare(
        `SELECT p.id, p.active AS personnel_active, tm.tenant_id, tm.active,
                tm.is_tenant_admin
         FROM personnel p
         LEFT JOIN tenant_members tm ON tm.personnel_id = p.id`,
      )
      .all<{
        id: string;
        personnel_active: number;
        tenant_id: string | null;
        active: number;
        is_tenant_admin: number;
      }>();
    expect(results).toHaveLength(countsBefore.personnel ?? -1);
    for (const row of results) {
      expect(row.tenant_id).toBe("tnt_tps1");
      expect(row.active).toBe(row.personnel_active);
      expect(row.is_tenant_admin).toBe(0);
    }
    // Fixture memuat personnel nonaktif, jadi ada keanggotaan nonaktif.
    const inactive = personnelRows.filter((row) => row.active === 0);
    expect(await count("tenant_members", "active = 0")).toBe(inactive.length);
  });

  it("is_admin tidak berubah dan tidak ada Admin_Tenant (Req 18.4)", async () => {
    const after = (
      await db()
        .prepare("SELECT id, is_admin FROM personnel ORDER BY id")
        .all<{ id: string; is_admin: number }>()
    ).results;
    expect(after).toEqual(adminBefore);
    expect(await count("tenant_members", "is_tenant_admin <> 0")).toBe(0);
  });

  it("audit entitas Data_Per_Tenant ber-Tenant TPS 1, entitas lain NULL (Req 18.5)", async () => {
    const { results } = await db()
      .prepare("SELECT entity, tenant_id FROM audit_log")
      .all<{ entity: string; tenant_id: string | null }>();
    expect(results).toHaveLength(auditRows.length);
    for (const row of results) {
      expect(row.tenant_id).toBe(
        TENANT_AUDIT_ENTITIES.includes(row.entity) ? "tnt_tps1" : null,
      );
    }
  });

  it("saran lama mendapat snapshot Tenant pengirim TPS 1", async () => {
    const { results } = await db()
      .prepare("SELECT sender_tenants_json FROM suggestions")
      .all<{ sender_tenants_json: string }>();
    expect(results).toHaveLength(suggestionRows.length);
    for (const row of results) {
      expect(JSON.parse(row.sender_tenants_json)).toEqual([
        { id: "tnt_tps1", name: "TPS 1" },
      ]);
    }
  });

  it("index nama produk lama hilang dan index baru ada", async () => {
    const products = await indexNames("products");
    expect(products).not.toContain("products_name_unique");
    expect(products).not.toContain("products_name_lower_uq");
    expect(products).toContain("products_tenant_name_lower_uq");
    const expected: [string, string][] = [
      ["tenants", "tenants_name_lower_uq"],
      ["tenant_members", "tenant_members_personnel_idx"],
      ["tenant_members", "tenant_members_tenant_active_idx"],
      ["personnel_products", "personnel_products_tenant_idx"],
      ["projects", "projects_tenant_idx"],
      ["project_products", "project_products_tenant_idx"],
      ["project_stages", "project_stages_tenant_idx"],
      ["activities", "activities_tenant_date_idx"],
      ["evidence", "evidence_tenant_idx"],
      ["audit_log", "audit_log_tenant_at_idx"],
    ];
    for (const [table, index] of expected) {
      expect(await indexNames(table)).toContain(index);
    }
  });

  it("nama produk unik per Tenant, tanpa beda huruf besar/kecil", async () => {
    await expect(
      db()
        .prepare(
          "INSERT INTO products (id, name, tenant_id) VALUES ('prd_x', 'veeam', 'tnt_tps1')",
        )
        .run(),
    ).rejects.toThrow(/UNIQUE constraint failed/);
    await db()
      .prepare(
        "INSERT INTO tenants (id, name, status, created_at, updated_at) VALUES ('tnt_b', 'Tim B', 'active', 0, 0)",
      )
      .run();
    await db()
      .prepare(
        "INSERT INTO products (id, name, tenant_id) VALUES ('prd_y', 'veeam', 'tnt_b')",
      )
      .run();
    expect(await count("products", "lower(name) = 'veeam'")).toBe(2);
  });
});
