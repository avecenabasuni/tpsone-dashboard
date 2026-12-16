// Test migrasi 0018 (multi-tenant) terhadap D1 kosong khusus test.
//
// Langkah: terapkan 0000 sampai 0017, isi fixture kaya, catat jumlah baris,
// terapkan 0018, lalu periksa hasilnya (Req 18.1 sampai 18.6 dan 18.10).
// Sesudah 0018, laporan, daftar sertifikasi, dan panel expiring dengan
// Pilihan_Tenant [TPS 1] harus sama dengan angka yang ditulis tangan di
// `test/fixtures/migration-0018.ts` (Req 8.11, 18.8), dan session personnel
// nonaktif tetap ditolak walaupun punya keanggotaan TPS 1 (Req 18.9).
import { applyD1Migrations } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { drizzle } from "drizzle-orm/d1";
import { Hono } from "hono";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { FIRST_TENANT_ID, FIRST_TENANT_NAME } from "../../shared/tenant";
import type { Actor, ReportSummary, TenantScope } from "../../shared/types";
import type { AppEnv } from "../../worker/app-env";
import { schema } from "../../worker/db/client";
import { onError } from "../../worker/middleware/error";
import { requestId } from "../../worker/middleware/request-id";
import { withSession } from "../../worker/middleware/session";
import {
  listCertifications,
  listExpiringCertifications,
} from "../../worker/services/certifications";
import type { ServiceCtx } from "../../worker/services/context";
import { reportSummary } from "../../worker/services/reports";
import {
  auditRows,
  EXPECTED_ALL,
  EXPECTED_ATTENTION,
  EXPECTED_CERT_LIST,
  EXPECTED_EXPIRING_IDS,
  EXPECTED_NOV,
  EXPECTED_OCT,
  type ExpectedReport,
  FIXTURE_TABLES,
  fixtureStatements,
  PERSON,
  personnelRows,
  REPORT_NOW,
  suggestionRows,
  TENANT_AUDIT_ENTITIES,
} from "../fixtures/migration-0018";
import { ORIGIN } from "../helpers/api";
import { orgScopeFor } from "../helpers/service-ctx";
import { AUTH_WARMUP_TIMEOUT_MS, warmUpAuth } from "../helpers/warm-up-auth";

beforeAll(warmUpAuth, AUTH_WARMUP_TIMEOUT_MS);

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
const after0018 = () =>
  env.TEST_MIGRATIONS.filter(
    (m) => m.name > "0018_" && !m.name.startsWith("0018_"),
  );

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
  await applyD1Migrations(db(), after0018());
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

// Admin seed (migrasi 0001): actor untuk memanggil service langsung.
const seedAdmin: Actor = {
  personnelId: PERSON.rizki,
  userId: "usr_seed_admin",
  email: "rizki.soeharto@berca.co.id",
  fullName: "Rizki Roihan Soeharto",
  shortName: "Rizki",
  role: "admin",
  isAdmin: true,
};

/** ServiceCtx di D1 migrasi dengan Pilihan_Tenant [TPS 1] dan "hari ini" 2026-11-26. */
function tps1Ctx(): ServiceCtx {
  return {
    db: drizzle(db(), { schema }),
    actor: seedAdmin,
    source: "manual",
    now: REPORT_NOW,
    tenants: {
      access: [{ id: FIRST_TENANT_ID, name: FIRST_TENANT_NAME }],
      selected: [FIRST_TENANT_ID],
      memberships: [{ tenantId: FIRST_TENANT_ID, isTenantAdmin: false }],
    },
    org: orgScopeFor(seedAdmin),
  };
}

/** Bagian laporan yang diharapkan, dibentuk dari `ReportSummary` hasil service. */
function pickReport(summary: ReportSummary): ExpectedReport {
  const certCount = (row: ReportSummary["cert_recap"]["total"]) => ({
    training: row.training,
    certification: row.certification,
    training_planned: row.training_planned,
    training_done: row.training_done,
    certification_planned: row.certification_planned,
    certification_passed: row.certification_passed,
    certification_failed: row.certification_failed,
    ongoing: row.ongoing,
  });
  const funnel = Object.fromEntries(
    summary.funnel.map((item) => [item.stage, item.count]),
  ) as ExpectedReport["funnel"];
  return {
    previous_month: summary.previous_month,
    kpi: summary.kpi,
    kpi_delta: summary.kpi_delta,
    funnel,
    breakdown: {
      rows: summary.breakdown.rows.map((row) => ({
        id: row.personnel.id,
        active: row.personnel.active,
        projects_handled: row.projects_handled,
        stages: row.stages,
      })),
      total: {
        projects_handled: summary.breakdown.total.projects_handled,
        stages: summary.breakdown.total.stages,
      },
    },
    weeks: summary.productivity.weeks.map((week) => [week.start, week.end]),
    series: summary.productivity.series.map((item) => ({
      id: item.personnel_id,
      counts: item.counts,
    })),
    cert_recap: {
      rows: summary.cert_recap.rows.map((row) => ({
        id: row.personnel.id,
        counts: certCount(row),
      })),
      total: certCount(summary.cert_recap.total),
    },
  };
}

/**
 * Fixture mencatat admin seed sebagai staff. Setelah hierarki RBAC (migrasi
 * 0020) dia ber-role admin, sehingga tidak lagi punya baris per-personnel di
 * tabel laporan (hanya role staff). Total dan KPI tidak berubah.
 */
function withoutSeedAdminRows(expected: ExpectedReport): ExpectedReport {
  const notAdmin = (row: { id: string }) => row.id !== PERSON.rizki;
  return {
    ...expected,
    breakdown: {
      ...expected.breakdown,
      rows: expected.breakdown.rows.filter(notAdmin),
    },
    series: expected.series.filter(notAdmin),
    cert_recap: {
      ...expected.cert_recap,
      rows: expected.cert_recap.rows.filter(notAdmin),
    },
  };
}

describe("migrasi 0018: angka laporan dengan Pilihan_Tenant [TPS 1] sama dengan sebelum migrasi (Req 8.11, 18.8)", () => {
  it.each([
    ["ALL", EXPECTED_ALL],
    ["2026-10", EXPECTED_OCT],
    ["2026-11", EXPECTED_NOV],
  ])(
    "reportSummary periode %s (KPI, funnel, breakdown, produktivitas, Rekap_Training)",
    async (month, expected) => {
      const summary = await reportSummary(tps1Ctx(), { month });
      expect(summary.month).toBe(month);
      expect(pickReport(summary)).toEqual(withoutSeedAdminRows(expected));
      // Panel "Perlu perhatian" tidak bergantung periode.
      expect(summary.attention).toEqual(EXPECTED_ATTENTION);
    },
  );

  it("Rekap_Training menghitung sertifikasi personnel nonaktif", async () => {
    const summary = await reportSummary(tps1Ctx(), { month: "ALL" });
    const byId = new Map(
      summary.cert_recap.rows.map((row) => [row.personnel.id, row]),
    );
    expect(byId.get(PERSON.resign)?.personnel.active).toBe(false);
    expect(byId.get(PERSON.resign)?.certification_passed).toBe(1);
    expect(byId.get(PERSON.resign)?.training_done).toBe(1);
    expect(byId.get(PERSON.mgrResign)?.certification_failed).toBe(1);
    expect(summary.cert_recap.total.training).toBe(3);
    expect(summary.cert_recap.total.certification).toBe(3);
  });

  it("listCertifications memuat semua sertifikasi, termasuk milik personnel nonaktif", async () => {
    const list = await listCertifications(tps1Ctx(), {});
    const picked = list.map(
      ({ can_edit, tenants, created_at, updated_at, ...rest }) => rest,
    );
    expect(picked).toEqual(EXPECTED_CERT_LIST);
    for (const item of list) {
      expect(item.tenants).toEqual([
        { id: FIRST_TENANT_ID, name: FIRST_TENANT_NAME },
      ]);
    }
  });

  it("listExpiringCertifications 90 hari memuat sertifikasi personnel nonaktif, urut expiry", async () => {
    const list = await listExpiringCertifications(tps1Ctx(), {
      withinDays: 90,
      limit: 50,
    });
    expect(list.map((item) => item.id)).toEqual(EXPECTED_EXPIRING_IDS);
  });
});

/**
 * Cookie session untuk personnel di D1 migrasi: user Better Auth dibuat di
 * `MIGRATION_TEST_DB` lewat plugin `testUtils`, lalu ditautkan ke personnel.
 */
async function sessionCookieFor(
  personnelId: string,
  email: string,
): Promise<string> {
  const [{ betterAuth }, { drizzleAdapter }, { testUtils }] = await Promise.all(
    [
      import("better-auth"),
      import("better-auth/adapters/drizzle"),
      import("better-auth/plugins"),
    ],
  );
  const testAuth = betterAuth({
    secret: env.BETTER_AUTH_SECRET,
    baseURL: env.BETTER_AUTH_URL,
    basePath: "/api/auth",
    database: drizzleAdapter(drizzle(db(), { schema }), {
      provider: "sqlite",
      schema,
    }),
    plugins: [testUtils()],
  });
  const test = (await testAuth.$context).test;
  const user = await test.saveUser(
    test.createUser({ email, name: email, emailVerified: true }),
  );
  await db()
    .prepare("UPDATE personnel SET user_id = ? WHERE id = ?")
    .bind(user.id, personnelId)
    .run();
  const login = await test.login({ userId: user.id });
  const cookie = login.headers.get("cookie");
  if (!cookie) throw new Error("testUtils.login tidak menghasilkan cookie");
  return cookie;
}

/** App kecil: hanya `withSession`, dibaca terhadap D1 migrasi lewat override binding `DB`. */
const scopeApp = new Hono<AppEnv>()
  .use("*", requestId)
  .use("*", withSession)
  .get("/api/_scope", (c) => c.json(c.var.tenants));
scopeApp.onError(onError);

async function requestScope(cookie: string): Promise<Response> {
  return scopeApp.request(
    `${ORIGIN}/api/_scope`,
    { headers: { cookie } },
    { ...env, DB: db() },
  );
}

describe("migrasi 0018: session personnel nonaktif (Req 18.9)", () => {
  it("personnel nonaktif ditolak 401 walaupun punya keanggotaan TPS 1", async () => {
    const membership = await db()
      .prepare(
        "SELECT tenant_id, active FROM tenant_members WHERE personnel_id = ?",
      )
      .bind(PERSON.resign)
      .first<{ tenant_id: string; active: number }>();
    expect(membership).toEqual({ tenant_id: FIRST_TENANT_ID, active: 0 });

    const cookie = await sessionCookieFor(
      PERSON.resign,
      "resigned@berca.co.id",
    );
    const response = await requestScope(cookie);
    expect(response.status).toBe(401);
  });

  it("kontrol: personnel aktif dengan keanggotaan TPS 1 diterima dan mendapat [TPS 1]", async () => {
    const cookie = await sessionCookieFor(PERSON.staffA, "staff.a@berca.co.id");
    const response = await requestScope(cookie);
    expect(response.status).toBe(200);
    const scope = (await response.json()) as TenantScope;
    expect(scope.selected).toEqual([FIRST_TENANT_ID]);
    expect(scope.access.map((tenant) => tenant.id)).toEqual([FIRST_TENANT_ID]);
  });
});
