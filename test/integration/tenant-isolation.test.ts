// Suite anti bocor multi-tenant (Req 3.9, design.md multi-tenant "Suite anti
// bocor"). Fixture dua Tenant: A = Tenant_Pertama `tnt_tps1`, B = Tenant baru.
// Actor adalah Anggota A dengan Pilihan_Tenant [A]. Setiap kasus memeriksa
// status yang diharapkan dan bahwa snapshot baris B tidak berubah.
//
// Setiap task service menambah baris kasusnya sendiri di file ini.
import { env } from "cloudflare:workers";
import { Hono } from "hono";
import { beforeAll, describe, expect, it } from "vitest";
import { FIRST_TENANT_ID, TENANT_HEADER } from "../../shared/tenant";
import type { TenantScope } from "../../shared/types";
import type { AppEnv } from "../../worker/app-env";
import { onError } from "../../worker/middleware/error";
import { requestId } from "../../worker/middleware/request-id";
import { withSession } from "../../worker/middleware/session";
import { api, type ErrorBody, ORIGIN, readJson } from "../helpers/api";
import { createTestActor } from "../helpers/create-test-actor";
import {
  buildTwoTenantFixture,
  insertTenant,
  setTenantStatus,
  snapshotSide,
} from "../helpers/tenant-fixtures";
import { AUTH_WARMUP_TIMEOUT_MS, warmUpAuth } from "../helpers/warm-up-auth";

beforeAll(warmUpAuth, AUTH_WARMUP_TIMEOUT_MS);

/** App kecil yang hanya memasang `withSession`, untuk membaca `TenantScope`. */
const scopeApp = new Hono<AppEnv>()
  .use("*", requestId)
  .use("*", withSession)
  .get("/api/_scope", (c) => c.json(c.var.tenants));
scopeApp.onError(onError);

async function readScope(
  cookie: string,
  headers: Record<string, string> = {},
): Promise<{ status: number; scope: TenantScope | null }> {
  const response = await scopeApp.request(
    `${ORIGIN}/api/_scope`,
    { headers: { cookie, ...headers } },
    env,
  );
  if (response.status !== 200) {
    return { status: response.status, scope: null };
  }
  return { status: 200, scope: await readJson<TenantScope>(response) };
}

/** Rute data yang dipakai untuk memeriksa middleware (GET, tanpa efek). */
const DATA_ROUTES = [
  "/projects",
  "/activities",
  "/certifications",
  "/products",
  "/reports/summary",
  "/customers",
];

describe("Middleware", () => {
  it("tanpa header memakai [tnt_tps1]", async () => {
    const staff = await createTestActor({ role: "staff" });
    const { status, scope } = await readScope(staff.cookie);
    expect(status).toBe(200);
    expect(scope?.selected).toEqual([FIRST_TENANT_ID]);
    expect(scope?.access.map((t) => t.id)).toEqual([FIRST_TENANT_ID]);
    expect(scope?.memberships).toEqual([
      { tenantId: FIRST_TENANT_ID, isTenantAdmin: false },
    ]);

    const response = await api("GET", "/projects", { cookie: staff.cookie });
    expect(response.status).toBe(200);
  });

  it("header berisi Tenant B untuk actor A dibalas 403 tanpa mengubah B", async () => {
    const { a, b } = await buildTwoTenantFixture();
    const before = await snapshotSide(b);

    for (const actor of [a.staff1, a.manager, a.tenantAdmin]) {
      for (const value of [b.tenantId, `${a.tenantId},${b.tenantId}`]) {
        const scope = await readScope(actor.cookie, { [TENANT_HEADER]: value });
        expect(scope.status).toBe(403);

        const list = await api("GET", "/projects", {
          cookie: actor.cookie,
          headers: { [TENANT_HEADER]: value },
        });
        expect(list.status).toBe(403);
        const body = await readJson<ErrorBody>(list);
        expect(body.error.code).toBe("forbidden");
        expect(body.error.message).toBe(
          "Anda tidak punya akses ke tim yang dipilih.",
        );

        const del = await api("DELETE", `/projects/${b.projectId}`, {
          cookie: actor.cookie,
          headers: { [TENANT_HEADER]: value },
        });
        expect(del.status).toBe(403);
      }
    }

    expect(await snapshotSide(b)).toEqual(before);
  });

  it("header berisi Tenant A sendiri diterima", async () => {
    const { a } = await buildTwoTenantFixture();
    const { status, scope } = await readScope(a.staff1.cookie, {
      [TENANT_HEADER]: a.tenantId,
    });
    expect(status).toBe(200);
    expect(scope?.selected).toEqual([a.tenantId]);
  });

  it("Admin_Global boleh memilih Tenant mana pun yang aktif", async () => {
    const { a, b } = await buildTwoTenantFixture();
    const admin = await createTestActor({ role: "staff", isAdmin: true });

    const both = await readScope(admin.cookie);
    expect(both.status).toBe(200);
    // Tanpa pilihan tersimpan: semua Tenant_Akses (Req 9.5).
    expect([...(both.scope?.selected ?? [])].sort()).toEqual(
      [a.tenantId, b.tenantId].sort(),
    );

    const onlyA = await readScope(admin.cookie, {
      [TENANT_HEADER]: a.tenantId,
    });
    expect(onlyA.scope?.selected).toEqual([a.tenantId]);
    // Admin_Global ber-role staff tetap Anggota satu Tenant.
    expect(onlyA.scope?.memberships).toEqual([
      { tenantId: FIRST_TENANT_ID, isTenantAdmin: false },
    ]);
  });

  it("header berisi Tenant diarsip dibalas 403, juga untuk Admin_Global", async () => {
    const archived = await insertTenant({ status: "archived" });
    const staff = await createTestActor({
      role: "staff",
      memberships: [{ tenantId: FIRST_TENANT_ID }, { tenantId: archived }],
    });
    const admin = await createTestActor({ role: "manager", isAdmin: true });

    for (const actor of [staff, admin]) {
      const scope = await readScope(actor.cookie, {
        [TENANT_HEADER]: archived,
      });
      expect(scope.status).toBe(403);
      const response = await api("GET", "/projects", {
        cookie: actor.cookie,
        headers: { [TENANT_HEADER]: archived },
      });
      expect(response.status).toBe(403);
    }

    // Keanggotaan di Tenant diarsip tidak masuk Tenant_Akses.
    const { scope } = await readScope(staff.cookie);
    expect(scope?.access.map((t) => t.id)).toEqual([FIRST_TENANT_ID]);
    expect(scope?.memberships.map((m) => m.tenantId)).toEqual([
      FIRST_TENANT_ID,
    ]);
  });

  it("format header salah dibalas 400", async () => {
    const staff = await createTestActor({ role: "staff" });
    const tooMany = Array.from({ length: 101 }, (_, i) => `t${i}`).join(",");
    for (const value of ["", ",", "tnt_tps1,,x", "x".repeat(65), tooMany]) {
      const response = await api("GET", "/projects", {
        cookie: staff.cookie,
        headers: { [TENANT_HEADER]: value },
      });
      expect(response.status).toBe(400);
      const body = await readJson<ErrorBody>(response);
      expect(body.error.code).toBe("validation");
      expect(body.error.message).toBe("Pilihan tim tidak valid.");
    }
  });

  it("personnel tanpa Tenant_Akses dibalas 403 di rute data, /api/me tetap 200", async () => {
    const lonely = await createTestActor({ role: "staff", memberships: [] });

    for (const path of DATA_ROUTES) {
      const response = await api("GET", path, { cookie: lonely.cookie });
      expect(response.status, path).toBe(403);
      const body = await readJson<ErrorBody>(response);
      expect(body.error.message).toBe("Anda belum terdaftar di tim mana pun.");
    }
    for (const path of ["/personnel", "/settings", "/divisions"]) {
      const response = await api("GET", path, { cookie: lonely.cookie });
      expect(response.status, path).toBe(403);
    }
    const create = await api("POST", "/suggestions", {
      cookie: lonely.cookie,
      body: { title: "Saran", body: "Isi saran" },
    });
    expect(create.status).toBe(403);

    const me = await api("GET", "/me", { cookie: lonely.cookie });
    expect(me.status).toBe(200);
    // `/api/me` tidak membaca header, jadi pilihan basi tidak membuatnya 403.
    const meWithHeader = await api("GET", "/me", {
      cookie: lonely.cookie,
      headers: { [TENANT_HEADER]: "tnt_tidak_ada" },
    });
    expect(meWithHeader.status).toBe(200);

    const google = await api("GET", "/google/status", {
      cookie: lonely.cookie,
    });
    expect(google.status).toBe(200);
  });

  it("Anggota Tenant diarsip tanpa Tenant lain dibalas 403, Admin_Global tetap bisa membuka rute admin", async () => {
    const staff = await createTestActor({ role: "staff" });
    const admin = await createTestActor({ role: "staff", isAdmin: true });
    await setTenantStatus(FIRST_TENANT_ID, "archived");

    const data = await api("GET", "/projects", { cookie: staff.cookie });
    expect(data.status).toBe(403);
    const me = await api("GET", "/me", { cookie: staff.cookie });
    expect(me.status).toBe(200);

    // Tidak ada Tenant aktif: Admin_Global tanpa Tenant_Akses.
    const adminData = await api("GET", "/projects", { cookie: admin.cookie });
    expect(adminData.status).toBe(403);
    for (const path of [
      "/personnel",
      "/settings",
      "/divisions",
      "/suggestions",
    ]) {
      const response = await api("GET", path, { cookie: admin.cookie });
      expect(response.status, path).toBe(200);
    }
  });
});
