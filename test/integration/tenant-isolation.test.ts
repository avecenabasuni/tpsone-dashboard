// Suite anti bocor multi-tenant (Req 3.9, design.md multi-tenant "Suite anti
// bocor"). Fixture dua Tenant: A = Tenant_Pertama `tnt_tps1`, B = Tenant baru.
// Actor adalah Anggota A dengan Pilihan_Tenant [A]. Setiap kasus memeriksa
// status yang diharapkan dan bahwa snapshot baris B tidak berubah.
//
// Setiap task service menambah baris kasusnya sendiri di file ini.
import { env } from "cloudflare:workers";
import { eq } from "drizzle-orm";
import { Hono } from "hono";
import { beforeAll, describe, expect, it } from "vitest";
import { FIRST_TENANT_ID, TENANT_HEADER } from "../../shared/tenant";
import type {
  ActivityView,
  FindOrCreateResult,
  ProductView,
  ProjectListResponse,
  SalesPersonView,
  TenantScope,
} from "../../shared/types";
import type { AppEnv } from "../../worker/app-env";
import { getDb, schema } from "../../worker/db/client";
import { onError } from "../../worker/middleware/error";
import { requestId } from "../../worker/middleware/request-id";
import { withSession } from "../../worker/middleware/session";
import { api, type ErrorBody, ORIGIN, readJson } from "../helpers/api";
import { createTestActor, type TestActor } from "../helpers/create-test-actor";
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

/** Request dengan Pilihan_Tenant [tenantId] untuk satu actor. */
function scoped(actor: TestActor, tenantId: string) {
  return { cookie: actor.cookie, headers: { [TENANT_HEADER]: tenantId } };
}

/** Sales untuk body project. Sales bersifat global, jadi dibuat lewat find-or-create. */
async function salesIdFor(actor: TestActor, tenantId: string): Promise<string> {
  const response = await api("POST", "/sales-people", {
    ...scoped(actor, tenantId),
    body: { name: "Sales Anti Bocor", division_id: "div_eri" },
  });
  const result = await readJson<FindOrCreateResult<SalesPersonView>>(response);
  return result.item.id;
}

describe("Anti bocor: projects.ts", () => {
  it("daftar tanpa data B, termasuk filter tps dan product milik B", async () => {
    const { a, b } = await buildTwoTenantFixture();
    const before = await snapshotSide(b);
    const adminA = await createTestActor({ role: "manager", isAdmin: true });

    for (const actor of [a.staff1, a.manager, a.tenantAdmin, adminA]) {
      const opts = scoped(actor, a.tenantId);
      const list = await readJson<ProjectListResponse>(
        await api("GET", "/projects", opts),
      );
      const ids = list.items.map((item) => item.id);
      expect(ids).toContain(a.projectId);
      expect(ids).not.toContain(b.projectId);

      const byOwnerB = await readJson<ProjectListResponse>(
        await api("GET", `/projects?tps=${b.staff1.actor.personnelId}`, opts),
      );
      expect(byOwnerB.total).toBe(0);

      const byProductB = await readJson<ProjectListResponse>(
        await api("GET", `/projects?product=${b.productId}`, opts),
      );
      expect(byProductB.total).toBe(0);
    }

    expect(await snapshotSide(b)).toEqual(before);
  });

  it("detail project B dibalas 404 untuk semua actor dengan Pilihan [A]", async () => {
    const { a, b } = await buildTwoTenantFixture();
    const before = await snapshotSide(b);
    const adminA = await createTestActor({ role: "manager", isAdmin: true });

    for (const actor of [a.staff1, a.manager, a.tenantAdmin, adminA]) {
      const response = await api(
        "GET",
        `/projects/${b.projectId}`,
        scoped(actor, a.tenantId),
      );
      expect(response.status).toBe(404);
    }

    expect(await snapshotSide(b)).toEqual(before);
  });

  it("create dengan tenant_id, owner, atau produk milik B dibalas 400", async () => {
    const { a, b } = await buildTwoTenantFixture();
    const before = await snapshotSide(b);
    const adminA = await createTestActor({ role: "manager", isAdmin: true });

    for (const actor of [a.manager, adminA]) {
      const opts = scoped(actor, a.tenantId);
      const base = {
        customer_id: a.customerId,
        sales_person_id: await salesIdFor(actor, a.tenantId),
        owner_id: a.staff1.actor.personnelId,
        product_ids: [a.productId],
      };

      const tenantB = await api("POST", "/projects", {
        ...opts,
        body: { ...base, tenant_id: b.tenantId },
      });
      expect(tenantB.status).toBe(400);
      expect((await readJson<ErrorBody>(tenantB)).error.fields).toHaveProperty(
        "tenant_id",
      );

      const ownerB = await api("POST", "/projects", {
        ...opts,
        body: { ...base, owner_id: b.staff1.actor.personnelId },
      });
      expect(ownerB.status).toBe(400);
      expect((await readJson<ErrorBody>(ownerB)).error.fields).toHaveProperty(
        "owner_id",
      );

      const productB = await api("POST", "/projects", {
        ...opts,
        body: { ...base, product_ids: [b.productId] },
      });
      expect(productB.status).toBe(400);
      expect((await readJson<ErrorBody>(productB)).error.fields).toHaveProperty(
        "product_ids",
      );
    }

    // Staff A: produk B dan tenant_id B juga ditolak.
    const staffOpts = scoped(a.staff1, a.tenantId);
    const staffSales = await salesIdFor(a.staff1, a.tenantId);
    const staffProductB = await api("POST", "/projects", {
      ...staffOpts,
      body: {
        customer_id: a.customerId,
        sales_person_id: staffSales,
        product_ids: [b.productId],
      },
    });
    expect(staffProductB.status).toBe(400);
    const staffTenantB = await api("POST", "/projects", {
      ...staffOpts,
      body: {
        customer_id: a.customerId,
        sales_person_id: staffSales,
        product_ids: [a.productId],
        tenant_id: b.tenantId,
      },
    });
    expect(staffTenantB.status).toBe(400);

    expect(await snapshotSide(b)).toEqual(before);
  });

  it("update project A ke owner atau produk B dibalas 400, dan project B dibalas 404", async () => {
    const { a, b } = await buildTwoTenantFixture();
    const before = await snapshotSide(b);

    const ownerB = await api("PATCH", `/projects/${a.projectId}`, {
      ...scoped(a.manager, a.tenantId),
      body: { owner_id: b.staff1.actor.personnelId },
    });
    expect(ownerB.status).toBe(400);
    expect((await readJson<ErrorBody>(ownerB)).error.fields).toHaveProperty(
      "owner_id",
    );

    const productB = await api("PATCH", `/projects/${a.projectId}`, {
      ...scoped(a.manager, a.tenantId),
      body: { product_ids: [b.productId] },
    });
    expect(productB.status).toBe(400);
    expect((await readJson<ErrorBody>(productB)).error.fields).toHaveProperty(
      "product_ids",
    );

    for (const actor of [a.manager, a.tenantAdmin, a.staff1]) {
      const opts = scoped(actor, a.tenantId);
      const patch = await api("PATCH", `/projects/${b.projectId}`, {
        ...opts,
        body: { notes: "dari A" },
      });
      expect(patch.status).toBe(404);
      const del = await api("DELETE", `/projects/${b.projectId}`, opts);
      expect(del.status).toBe(404);
    }

    expect(await snapshotSide(b)).toEqual(before);
  });

  it("Admin_Global dengan Pilihan [A] tidak melihat data B, dan tanpa pilihan melihatnya", async () => {
    const { a, b } = await buildTwoTenantFixture();
    const adminA = await createTestActor({ role: "manager", isAdmin: true });

    const withA = await readJson<ProjectListResponse>(
      await api("GET", "/projects", scoped(adminA, a.tenantId)),
    );
    expect(withA.items.map((item) => item.id)).not.toContain(b.projectId);

    const allAccess = await readJson<ProjectListResponse>(
      await api("GET", "/projects", { cookie: adminA.cookie }),
    );
    expect(allAccess.items.map((item) => item.id)).toContain(b.projectId);
  });
});

describe("Anti bocor: stages.ts", () => {
  it("stage project B dibalas 404, dan stage B tidak bisa dijangkau lewat project A", async () => {
    const { a, b } = await buildTwoTenantFixture();
    const before = await snapshotSide(b);
    const adminA = await createTestActor({ role: "manager", isAdmin: true });

    for (const actor of [a.manager, a.tenantAdmin, a.staff1, adminA]) {
      const opts = scoped(actor, a.tenantId);
      const add = await api("POST", `/projects/${b.projectId}/stages`, {
        ...opts,
        body: { stage: "poc" },
      });
      expect(add.status).toBe(404);

      const edit = await api(
        "PATCH",
        `/projects/${b.projectId}/stages/${b.stageId}`,
        { ...opts, body: { date: "2026-05-01" } },
      );
      expect(edit.status).toBe(404);

      const del = await api(
        "DELETE",
        `/projects/${b.projectId}/stages/${b.stageId}`,
        opts,
      );
      expect(del.status).toBe(404);
    }

    // Stage B lewat URL project A juga 404.
    const crossEdit = await api(
      "PATCH",
      `/projects/${a.projectId}/stages/${b.stageId}`,
      { ...scoped(a.manager, a.tenantId), body: { date: "2026-05-01" } },
    );
    expect(crossEdit.status).toBe(404);
    const crossDelete = await api(
      "DELETE",
      `/projects/${a.projectId}/stages/${b.stageId}`,
      scoped(a.manager, a.tenantId),
    );
    expect(crossDelete.status).toBe(404);

    expect(await snapshotSide(b)).toEqual(before);
  });
});

describe("Anti bocor: activities.ts", () => {
  it("daftar tanpa data B, termasuk filter tps milik B", async () => {
    const { a, b } = await buildTwoTenantFixture();
    const before = await snapshotSide(b);
    const adminA = await createTestActor({ role: "manager", isAdmin: true });

    for (const actor of [a.staff1, a.manager, a.tenantAdmin, adminA]) {
      const opts = scoped(actor, a.tenantId);
      const list = await readJson<{ items: ActivityView[] }>(
        await api("GET", "/activities", opts),
      );
      const ids = list.items.map((item) => item.id);
      expect(ids).toContain(a.activityId);
      expect(ids).not.toContain(b.activityId);

      const byPersonnelB = await readJson<{ items: ActivityView[] }>(
        await api("GET", `/activities?tps=${b.staff1.actor.personnelId}`, opts),
      );
      expect(byPersonnelB.items).toHaveLength(0);
    }

    expect(await snapshotSide(b)).toEqual(before);
  });

  it("create dengan tenant_id atau personnel milik B dibalas 400", async () => {
    const { a, b } = await buildTwoTenantFixture();
    const before = await snapshotSide(b);
    const adminA = await createTestActor({ role: "manager", isAdmin: true });
    const base = {
      type_id: "meeting",
      date: "2026-05-06",
      summary: "Aktivitas lintas tim",
    };

    for (const actor of [a.manager, adminA]) {
      const opts = scoped(actor, a.tenantId);
      const tenantB = await api("POST", "/activities", {
        ...opts,
        body: {
          ...base,
          personnel_id: a.staff1.actor.personnelId,
          tenant_id: b.tenantId,
        },
      });
      expect(tenantB.status).toBe(400);
      expect((await readJson<ErrorBody>(tenantB)).error.fields).toHaveProperty(
        "tenant_id",
      );

      const personnelB = await api("POST", "/activities", {
        ...opts,
        body: { ...base, personnel_id: b.staff1.actor.personnelId },
      });
      expect(personnelB.status).toBe(400);
      expect(
        (await readJson<ErrorBody>(personnelB)).error.fields,
      ).toHaveProperty("personnel_id");
    }

    // Staff A: tenant_id B juga ditolak.
    const staffTenantB = await api("POST", "/activities", {
      ...scoped(a.staff1, a.tenantId),
      body: { ...base, tenant_id: b.tenantId },
    });
    expect(staffTenantB.status).toBe(400);

    expect(await snapshotSide(b)).toEqual(before);
  });

  it("update dan delete aktivitas B dibalas 404", async () => {
    const { a, b } = await buildTwoTenantFixture();
    const before = await snapshotSide(b);
    const adminA = await createTestActor({ role: "manager", isAdmin: true });

    for (const actor of [a.manager, a.tenantAdmin, a.staff1, adminA]) {
      const opts = scoped(actor, a.tenantId);
      const patch = await api("PATCH", `/activities/${b.activityId}`, {
        ...opts,
        body: { summary: "dari A" },
      });
      expect(patch.status).toBe(404);
      const del = await api("DELETE", `/activities/${b.activityId}`, opts);
      expect(del.status).toBe(404);
    }

    expect(await snapshotSide(b)).toEqual(before);
  });

  it("aktivitas baru tercatat di Tenant terpilih dengan evidence dan audit Tenant itu", async () => {
    const { a, b } = await buildTwoTenantFixture();
    const before = await snapshotSide(b);

    const created = await api("POST", "/activities", {
      ...scoped(a.staff1, a.tenantId),
      body: {
        type_id: "meeting",
        date: "2026-05-06",
        summary: "Aktivitas baru A",
        evidence_links: ["https://example.com/bukti"],
      },
    });
    expect(created.status).toBe(201);
    const view = await readJson<ActivityView>(created);

    const db = getDb(env);
    const [row] = await db
      .select()
      .from(schema.activities)
      .where(eq(schema.activities.id, view.id));
    expect(row?.tenantId).toBe(a.tenantId);
    const evidenceRows = await db
      .select()
      .from(schema.evidence)
      .where(eq(schema.evidence.activityId, view.id));
    expect(evidenceRows).toHaveLength(1);
    expect(evidenceRows[0]?.tenantId).toBe(a.tenantId);
    const [audit] = await db
      .select()
      .from(schema.auditLog)
      .where(eq(schema.auditLog.entityId, view.id));
    expect(audit?.tenantId).toBe(a.tenantId);

    expect(await snapshotSide(b)).toEqual(before);
  });
});

describe("Anti bocor: products.ts", () => {
  it("daftar tanpa produk B, dan ?tenant_id=B dibalas 404", async () => {
    const { a, b } = await buildTwoTenantFixture();
    const before = await snapshotSide(b);
    const adminA = await createTestActor({ role: "manager", isAdmin: true });

    for (const actor of [a.staff1, a.manager, a.tenantAdmin, adminA]) {
      const opts = scoped(actor, a.tenantId);
      const list = await readJson<ProductView[]>(
        await api("GET", "/products", opts),
      );
      expect(list.map((p) => p.id)).toContain(a.productId);
      expect(list.map((p) => p.id)).not.toContain(b.productId);
      expect(list.every((p) => p.tenant.id === a.tenantId)).toBe(true);

      const own = await api("GET", `/products?tenant_id=${a.tenantId}`, opts);
      expect(own.status).toBe(200);

      const other = await api("GET", `/products?tenant_id=${b.tenantId}`, opts);
      expect(other.status).toBe(404);
    }

    expect(await snapshotSide(b)).toEqual(before);
  });

  it("create dengan tenant_id B dibalas 400", async () => {
    const { a, b } = await buildTwoTenantFixture();
    const before = await snapshotSide(b);
    const adminA = await createTestActor({ role: "manager", isAdmin: true });

    for (const actor of [a.manager, a.tenantAdmin, a.staff1, adminA]) {
      const response = await api("POST", "/products", {
        ...scoped(actor, a.tenantId),
        body: { name: "Produk Lintas Tim", tenant_id: b.tenantId },
      });
      expect(response.status).toBe(400);
      expect((await readJson<ErrorBody>(response)).error.fields).toHaveProperty(
        "tenant_id",
      );
    }

    expect(await snapshotSide(b)).toEqual(before);
  });

  it("update dan delete produk B dibalas 404", async () => {
    const { a, b } = await buildTwoTenantFixture();
    const before = await snapshotSide(b);
    const adminA = await createTestActor({ role: "manager", isAdmin: true });

    for (const actor of [a.manager, a.tenantAdmin, a.staff1, adminA]) {
      const opts = scoped(actor, a.tenantId);
      const patch = await api("PATCH", `/products/${b.productId}`, {
        ...opts,
        body: { name: "Diubah dari A" },
      });
      expect(patch.status).toBe(404);
      const deactivate = await api("PATCH", `/products/${b.productId}`, {
        ...opts,
        body: { active: false },
      });
      expect(deactivate.status).toBe(404);
      const del = await api("DELETE", `/products/${b.productId}`, opts);
      expect(del.status).toBe(404);
    }

    expect(await snapshotSide(b)).toEqual(before);
  });

  it("nama produk boleh sama di Tenant lain, dan bentrok hanya di Tenant yang sama", async () => {
    const { a, b } = await buildTwoTenantFixture();
    const [rowB] = await getDb(env)
      .select({ name: schema.products.name })
      .from(schema.products)
      .where(eq(schema.products.id, b.productId));
    const nameB = rowB?.name ?? "";
    expect(nameB).not.toBe("");

    // Nama yang sama dengan produk B (huruf berbeda) boleh dibuat di A.
    const created = await api("POST", "/products", {
      ...scoped(a.manager, a.tenantId),
      body: { name: nameB.toUpperCase() },
    });
    expect(created.status).toBe(201);
    const view = await readJson<ProductView>(created);
    expect(view.tenant.id).toBe(a.tenantId);

    // Nama yang sama dengan produk A di A ditolak 409.
    const duplicate = await api("POST", "/products", {
      ...scoped(a.manager, a.tenantId),
      body: { name: nameB.toLowerCase() },
    });
    expect(duplicate.status).toBe(409);
    expect((await readJson<ErrorBody>(duplicate)).error.message).toBe(
      "Nama produk sudah ada di tim ini.",
    );
  });

  it("Admin_Global dengan dua Tenant wajib memilih tim saat membuat produk, audit memakai Tenant produk", async () => {
    const { a, b } = await buildTwoTenantFixture();
    const adminAll = await createTestActor({ role: "manager", isAdmin: true });

    const noTenant = await api("POST", "/products", {
      cookie: adminAll.cookie,
      body: { name: "Tanpa Tim" },
    });
    expect(noTenant.status).toBe(400);

    const created = await api("POST", "/products", {
      cookie: adminAll.cookie,
      body: { name: "Di Tim B", tenant_id: b.tenantId },
    });
    expect(created.status).toBe(201);
    const view = await readJson<ProductView>(created);
    expect(view.tenant.id).toBe(b.tenantId);

    const [audit] = await getDb(env)
      .select()
      .from(schema.auditLog)
      .where(eq(schema.auditLog.entityId, view.id));
    expect(audit?.tenantId).toBe(b.tenantId);

    // Daftar tanpa pilihan memuat kedua Tenant, dan ?tenant_id= menyempit.
    const all = await readJson<ProductView[]>(
      await api("GET", "/products", { cookie: adminAll.cookie }),
    );
    const tenantIds = new Set(all.map((p) => p.tenant.id));
    expect(tenantIds.has(a.tenantId)).toBe(true);
    expect(tenantIds.has(b.tenantId)).toBe(true);
    const onlyB = await readJson<ProductView[]>(
      await api("GET", `/products?tenant_id=${b.tenantId}`, {
        cookie: adminAll.cookie,
      }),
    );
    expect(onlyB.length).toBeGreaterThan(0);
    expect(onlyB.every((p) => p.tenant.id === b.tenantId)).toBe(true);
  });
});
