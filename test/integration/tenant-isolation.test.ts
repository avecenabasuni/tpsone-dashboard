// Suite anti bocor multi-tenant (Req 3.9, design.md multi-tenant "Suite anti
// bocor"). Fixture dua Tenant: A = Tenant_Pertama `tnt_tps1`, B = Tenant baru.
// Actor adalah Anggota A dengan Pilihan_Tenant [A]. Setiap kasus memeriksa
// status yang diharapkan dan bahwa snapshot baris B tidak berubah.
//
// Setiap task service menambah baris kasusnya sendiri di file ini.
import { env } from "cloudflare:workers";
import { eq, inArray } from "drizzle-orm";
import { Hono } from "hono";
import { beforeAll, describe, expect, it, vi } from "vitest";
import type { ChatRequest } from "../../shared/schemas/chat";
import { FIRST_TENANT_ID, TENANT_HEADER } from "../../shared/tenant";
import type {
  ActivityView,
  CertificationListResponse,
  CertificationView,
  CustomerView,
  FindOrCreateResult,
  PersonnelView,
  ProductView,
  ProjectListResponse,
  ReportSummary,
  SalesPersonView,
  SuggestionView,
  TenantScope,
} from "../../shared/types";
import { TurnBudget } from "../../worker/ai/budget";
import { handleChat } from "../../worker/ai/chat";
import { createDbTools } from "../../worker/ai/tools/db";
import { createGoogleTools } from "../../worker/ai/tools/google";
import type { AppEnv } from "../../worker/app-env";
import { getDb, schema } from "../../worker/db/client";
import { onError } from "../../worker/middleware/error";
import { requestId } from "../../worker/middleware/request-id";
import { withSession } from "../../worker/middleware/session";
import { listExpiringCertifications } from "../../worker/services/certifications";
import type { ServiceCtx } from "../../worker/services/context";
import { summarizeRecentChanges } from "../../worker/services/recent-changes";
import { reportSummary } from "../../worker/services/reports";
import { loadTeam } from "../../worker/services/team";
import { api, type ErrorBody, ORIGIN, readJson } from "../helpers/api";
import { uploadAttachment } from "../helpers/attachment-api";
import { createTestActor, type TestActor } from "../helpers/create-test-actor";
import { seedGoogleAccount } from "../helpers/google-account";
import { scriptedModel, textStep, toolCallStep } from "../helpers/mock-model";
import { jakartaOffset, jakartaToday } from "../helpers/project-fixtures";
import {
  allAuditRows,
  assignProducts,
  auditRowsFor,
  insertProduct,
  personnelProductIds,
} from "../helpers/seed-data";
import { createServiceCtxForTest, loadOrgScope } from "../helpers/service-ctx";
import {
  buildTwoTenantFixture as buildTwoTenantFixtureBase,
  insertTenant,
  moveMembership,
  resignPersonnel,
  setTenantStatus,
  snapshotSide,
  type TenantSide,
} from "../helpers/tenant-fixtures";
import { AUTH_WARMUP_TIMEOUT_MS, warmUpAuth } from "../helpers/warm-up-auth";

beforeAll(warmUpAuth, AUTH_WARMUP_TIMEOUT_MS);

/** Jadikan manager sisi itu atasan langsung semua staff di sisinya (RBAC hierarki). */
async function superviseSide(side: TenantSide): Promise<void> {
  const db = getDb(env);
  for (const person of [side.staff1, side.staff2, side.tenantAdmin]) {
    await db
      .update(schema.personnel)
      .set({ supervisorId: side.manager.actor.personnelId })
      .where(eq(schema.personnel.id, person.actor.personnelId));
  }
}

/**
 * Dua Tenant seperti fixture dasar, tetapi manager tiap sisi menjadi atasan
 * staff sisinya, sehingga manager melihat seluruh data tenantnya sendiri
 * (staff hanya melihat datanya sendiri). Aturan anti bocor tidak berubah.
 */
async function buildTwoTenantFixture(
  options: Parameters<typeof buildTwoTenantFixtureBase>[0] = {},
) {
  const sides = await buildTwoTenantFixtureBase(options);
  await superviseSide(sides.a);
  await superviseSide(sides.b);
  return sides;
}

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
      // Admin_Tenant ber-role staff hanya melihat project miliknya sendiri.
      if (actor !== a.tenantAdmin) expect(ids).toContain(a.projectId);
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
    // Owner B bukan bawahan manager A, jadi ditolak oleh aturan hierarki (403).
    expect(ownerB.status).toBe(403);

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

describe("Anti bocor: project-comments.ts dan project-history.ts", () => {
  it("komentar dan riwayat project B dibalas 404 untuk actor A, tanpa mengubah data B", async () => {
    const { a, b } = await buildTwoTenantFixture();
    const adminA = await createTestActor({ role: "manager", isAdmin: true });
    const comment = await api("POST", `/projects/${b.projectId}/comments`, {
      ...scoped(b.staff1, b.tenantId),
      body: { body: "Milik B" },
    });
    expect(comment.status).toBe(201);
    const commentId = (await readJson<{ id: string }>(comment)).id;
    const before = await snapshotSide(b);

    for (const actor of [a.manager, a.tenantAdmin, a.staff1, adminA]) {
      const opts = scoped(actor, a.tenantId);
      const base = `/projects/${b.projectId}`;
      expect((await api("GET", `${base}/comments`, opts)).status).toBe(404);
      expect((await api("GET", `${base}/history`, opts)).status).toBe(404);
      const add = await api("POST", `${base}/comments`, {
        ...opts,
        body: { body: "Intip" },
      });
      expect(add.status).toBe(404);
      const edit = await api("PATCH", `${base}/comments/${commentId}`, {
        ...opts,
        body: { body: "Ditimpa" },
      });
      expect(edit.status).toBe(404);
      const del = await api("DELETE", `${base}/comments/${commentId}`, opts);
      expect(del.status).toBe(404);

      // Komentar B lewat URL project A juga 404.
      const viaA = `/projects/${a.projectId}/comments/${commentId}`;
      expect((await api("DELETE", viaA, opts)).status).toBe(404);
    }

    const stillThere = await api("GET", `/projects/${b.projectId}/comments`, {
      ...scoped(b.staff1, b.tenantId),
    });
    expect(
      (await readJson<{ items: { body: string }[] }>(stillThere)).items.map(
        (item) => item.body,
      ),
    ).toEqual(["Milik B"]);
    expect(await snapshotSide(b)).toEqual(before);
  });
});

describe("Anti bocor: project-attachments.ts", () => {
  it("lampiran project B dibalas 404 untuk actor A, tanpa mengubah data B maupun objek R2", async () => {
    const { a, b } = await buildTwoTenantFixture();
    const adminA = await createTestActor({ role: "manager", isAdmin: true });
    const uploaded = await uploadAttachment(b.projectId, {
      ...scoped(b.staff1, b.tenantId),
    });
    expect(uploaded.status).toBe(201);
    const attachmentId = (await readJson<{ id: string }>(uploaded)).id;
    const key = `projects/${b.projectId}/${attachmentId}`;
    const before = await snapshotSide(b);

    for (const actor of [a.manager, a.tenantAdmin, a.staff1, adminA]) {
      const opts = scoped(actor, a.tenantId);
      const base = `/projects/${b.projectId}/attachments`;
      expect((await api("GET", base, opts)).status).toBe(404);
      expect((await uploadAttachment(b.projectId, opts)).status).toBe(404);
      const file = await api("GET", `${base}/${attachmentId}/download`, opts);
      expect(file.status).toBe(404);
      expect(
        (await api("DELETE", `${base}/${attachmentId}`, opts)).status,
      ).toBe(404);

      // Lampiran B lewat URL project A juga 404.
      const viaA = `/projects/${a.projectId}/attachments/${attachmentId}`;
      expect((await api("GET", `${viaA}/download`, opts)).status).toBe(404);
      expect((await api("DELETE", viaA, opts)).status).toBe(404);
    }

    const stillThere = await api(
      "GET",
      `/projects/${b.projectId}/attachments`,
      {
        ...scoped(b.staff1, b.tenantId),
      },
    );
    expect(
      (await readJson<{ items: { id: string }[] }>(stillThere)).items.map(
        (item) => item.id,
      ),
    ).toEqual([attachmentId]);
    expect(await env.ATTACHMENTS.head(key)).not.toBeNull();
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
      // Admin_Tenant ber-role staff hanya melihat aktivitas miliknya sendiri.
      if (actor !== a.tenantAdmin) expect(ids).toContain(a.activityId);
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

/** Daftar personnel lewat API dengan query string opsional. */
async function listPersonnelVia(
  opts: ReturnType<typeof scoped> | { cookie: string },
  query = "",
): Promise<PersonnelView[]> {
  const response = await api("GET", `/personnel${query}`, opts);
  expect(response.status).toBe(200);
  return readJson<PersonnelView[]>(response);
}

function personIds(side: {
  manager: TestActor;
  tenantAdmin: TestActor;
  staff1: TestActor;
  staff2: TestActor;
}): string[] {
  return [side.manager, side.tenantAdmin, side.staff1, side.staff2].map(
    (person) => person.actor.personnelId,
  );
}

describe("Anti bocor: personnel.ts", () => {
  it("daftar default dan ?tenant_id=A tanpa Anggota B, ?tenant_id=B dibalas 404", async () => {
    const { a, b } = await buildTwoTenantFixture();
    const adminA = await createTestActor({ role: "manager", isAdmin: true });
    const inactiveB = await createTestActor({
      role: "staff",
      active: false,
      memberships: [{ tenantId: b.tenantId }],
    });
    const before = await snapshotSide(b);

    for (const actor of [a.staff1, a.manager, a.tenantAdmin, adminA]) {
      const opts = scoped(actor, a.tenantId);
      const queries = [
        "",
        `?tenant_id=${a.tenantId}`,
        `?tenant_id=${a.tenantId}&role=staff`,
      ];
      for (const query of queries) {
        const list = await listPersonnelVia(opts, query);
        const ids = list.map((p) => p.id);
        expect(ids).toContain(a.staff1.actor.personnelId);
        for (const idB of personIds(b)) expect(ids).not.toContain(idB);
        expect(ids).not.toContain(inactiveB.actor.personnelId);
        for (const person of list) {
          expect(person.memberships.map((m) => m.tenant.id)).toEqual([
            a.tenantId,
          ]);
          expect(person.product_ids).not.toContain(b.productId);
        }
      }
      const staffOnly = await listPersonnelVia(
        opts,
        `?tenant_id=${a.tenantId}&role=staff`,
      );
      expect(staffOnly.every((p) => p.role === "staff")).toBe(true);

      const other = await api(
        "GET",
        `/personnel?tenant_id=${b.tenantId}`,
        opts,
      );
      expect(other.status).toBe(404);
    }

    expect(await snapshotSide(b)).toEqual(before);
  });

  it("include_inactive oleh admin tidak memuat personnel B, dan scope=all hanya untuk Admin_Global", async () => {
    const { a, b } = await buildTwoTenantFixture();
    const adminA = await createTestActor({ role: "manager", isAdmin: true });
    const inactiveB = await createTestActor({
      role: "staff",
      active: false,
      memberships: [{ tenantId: b.tenantId }],
    });
    const opts = scoped(adminA, a.tenantId);

    const withInactive = await listPersonnelVia(opts, "?include_inactive=1");
    const ids = withInactive.map((p) => p.id);
    expect(ids).toContain(a.staff1.actor.personnelId);
    for (const idB of [...personIds(b), inactiveB.actor.personnelId]) {
      expect(ids).not.toContain(idB);
    }

    const all = await listPersonnelVia(opts, "?scope=all&include_inactive=1");
    const allIds = all.map((p) => p.id);
    for (const idB of [...personIds(b), inactiveB.actor.personnelId]) {
      expect(allIds).toContain(idB);
    }

    for (const actor of [a.manager, a.tenantAdmin, a.staff1]) {
      const denied = await api("GET", "/personnel?scope=all", {
        ...scoped(actor, a.tenantId),
      });
      expect(denied.status).toBe(403);
    }
    const mixed = await api(
      "GET",
      `/personnel?scope=all&tenant_id=${a.tenantId}`,
      opts,
    );
    expect(mixed.status).toBe(400);
  });

  it("setPersonnelProducts dengan tenant_id B dibalas 404, dan target B tanpa tenant_id dibalas 404", async () => {
    const { a, b } = await buildTwoTenantFixture();
    const before = await snapshotSide(b);
    const adminA = await createTestActor({ role: "manager", isAdmin: true });
    const heldA = await personnelProductIds(a.staff1.actor.personnelId);
    const auditBefore = (await allAuditRows()).length;

    for (const actor of [a.manager, a.tenantAdmin, adminA]) {
      const opts = scoped(actor, a.tenantId);
      for (const target of [a.staff1, b.staff1]) {
        const response = await api(
          "PUT",
          `/personnel/${target.actor.personnelId}/products`,
          {
            ...opts,
            body: { tenant_id: b.tenantId, product_ids: [b.productId] },
          },
        );
        expect(response.status).toBe(404);
      }
      // Tanpa tenant_id: Tenant A, tetapi target Anggota B bukan Anggota A.
      const nonMember = await api(
        "PUT",
        `/personnel/${b.staff1.actor.personnelId}/products`,
        { ...opts, body: { product_ids: [a.productId] } },
      );
      expect(nonMember.status).toBe(404);
    }

    expect(await personnelProductIds(a.staff1.actor.personnelId)).toEqual(
      heldA,
    );
    expect((await allAuditRows()).length).toBe(auditBefore);
    expect(await snapshotSide(b)).toEqual(before);
  });

  it("produk B untuk staff A dibalas 400, sedangkan produk A tercatat di Tenant A dengan audit Tenant A", async () => {
    const { a, b } = await buildTwoTenantFixture();
    const before = await snapshotSide(b);
    const heldA = await personnelProductIds(a.staff1.actor.personnelId);

    for (const productIds of [[b.productId], [a.productId, b.productId]]) {
      for (const tenantField of [{}, { tenant_id: a.tenantId }]) {
        const response = await api(
          "PUT",
          `/personnel/${a.staff1.actor.personnelId}/products`,
          {
            ...scoped(a.manager, a.tenantId),
            body: { ...tenantField, product_ids: productIds },
          },
        );
        expect(response.status).toBe(400);
        expect(
          (await readJson<ErrorBody>(response)).error.fields,
        ).toHaveProperty("product_ids");
      }
    }
    expect(await personnelProductIds(a.staff1.actor.personnelId)).toEqual(
      heldA,
    );

    const extraA = await insertProduct({ tenantId: a.tenantId });
    const ok = await api(
      "PUT",
      `/personnel/${a.staff1.actor.personnelId}/products`,
      {
        ...scoped(a.manager, a.tenantId),
        body: { tenant_id: a.tenantId, product_ids: [a.productId, extraA] },
      },
    );
    expect(ok.status).toBe(200);
    const view = await readJson<PersonnelView>(ok);
    expect([...view.product_ids].sort()).toEqual([a.productId, extraA].sort());

    const [audit] = await getDb(env)
      .select()
      .from(schema.auditLog)
      .where(eq(schema.auditLog.entityId, a.staff1.actor.personnelId));
    expect(audit?.entity).toBe("personnel");
    expect(audit?.tenantId).toBe(a.tenantId);

    const rows = await getDb(env)
      .select()
      .from(schema.personnelProducts)
      .where(
        inArray(schema.personnelProducts.productId, [a.productId, extraA]),
      );
    expect(rows.every((row) => row.tenantId === a.tenantId)).toBe(true);
    expect(await snapshotSide(b)).toEqual(before);
  });

  it("createPersonnel dengan produk B dibalas 400 tanpa membuat personnel, produk A diterima", async () => {
    const { a, b } = await buildTwoTenantFixture();
    const before = await snapshotSide(b);
    const adminA = await createTestActor({ role: "manager", isAdmin: true });
    const body = {
      full_name: "Staff Lintas Tim",
      short_name: "Lintas",
      email: `lintas-${crypto.randomUUID().slice(0, 8)}@berca.co.id`,
      role: "staff",
      // Tahap_2: keanggotaan dan produk mengikuti `tenant_id` (MT-15).
      tenant_id: a.tenantId,
    };

    for (const productIds of [[b.productId], [a.productId, b.productId]]) {
      const response = await api("POST", "/personnel", {
        ...scoped(adminA, a.tenantId),
        body: { ...body, product_ids: productIds },
      });
      expect(response.status).toBe(400);
      expect((await readJson<ErrorBody>(response)).error.fields).toHaveProperty(
        "product_ids",
      );
    }
    const created = await getDb(env)
      .select({ id: schema.personnel.id })
      .from(schema.personnel)
      .where(eq(schema.personnel.email, body.email));
    expect(created).toHaveLength(0);

    const ok = await api("POST", "/personnel", {
      ...scoped(adminA, a.tenantId),
      body: { ...body, product_ids: [a.productId] },
    });
    expect(ok.status).toBe(201);
    const view = await readJson<PersonnelView>(ok);
    expect(view.memberships.map((m) => m.tenant.id)).toEqual([a.tenantId]);
    const links = await getDb(env)
      .select()
      .from(schema.personnelProducts)
      .where(eq(schema.personnelProducts.personnelId, view.id));
    expect(links.map((l) => l.tenantId)).toEqual([a.tenantId]);

    expect(await snapshotSide(b)).toEqual(before);
  });
});

describe("Anti bocor: team.ts", () => {
  it("loadTeam dengan pilihan [A] tanpa Anggota B, produk, dan Tenant B", async () => {
    const { a, b } = await buildTwoTenantFixture();
    const before = await snapshotSide(b);
    const ctx = createServiceCtxForTest(a.manager.actor, {
      org: await loadOrgScope(a.manager.actor),
    });
    expect(ctx.tenants.selected).toEqual([a.tenantId]);

    const team = await loadTeam(ctx);
    const ids = team.map((person) => person.id);
    expect(ids).toContain(a.staff1.actor.personnelId);
    for (const idB of personIds(b)) expect(ids).not.toContain(idB);

    const [productA] = await getDb(env)
      .select({ name: schema.products.name })
      .from(schema.products)
      .where(eq(schema.products.id, a.productId));
    const [productB] = await getDb(env)
      .select({ name: schema.products.name })
      .from(schema.products)
      .where(eq(schema.products.id, b.productId));
    const staff = team.find((p) => p.id === a.staff1.actor.personnelId);
    expect(staff?.products).toEqual([productA?.name]);
    for (const person of team) {
      expect(person.tenants.map((t) => t.id)).toEqual([a.tenantId]);
      expect(person.products).not.toContain(productB?.name);
    }

    expect(await snapshotSide(b)).toEqual(before);
  });

  it("loadTeam dengan pilihan [A,B] memuat Anggota kedua Tenant, manager dua Tenant memuat Tenant terpilih saja", async () => {
    const { a, b } = await buildTwoTenantFixture();
    const shared = await createTestActor({
      role: "manager",
      memberships: [{ tenantId: a.tenantId }, { tenantId: b.tenantId }],
    });
    await assignProducts(shared.actor.personnelId, [a.productId], a.tenantId);
    await assignProducts(shared.actor.personnelId, [b.productId], b.tenantId);
    // Manager bersama menjadi atasan staff kedua Tenant, supaya keduanya terjangkau.
    for (const staff of [a.staff1, b.staff1]) {
      await getDb(env)
        .update(schema.personnel)
        .set({ supervisorId: shared.actor.personnelId })
        .where(eq(schema.personnel.id, staff.actor.personnelId));
    }
    const sharedOrg = await loadOrgScope(shared.actor);
    const rows = await getDb(env)
      .select({ id: schema.tenants.id, name: schema.tenants.name })
      .from(schema.tenants)
      .where(inArray(schema.tenants.id, [a.tenantId, b.tenantId]));
    const access = [...rows].sort((x, y) => x.name.localeCompare(y.name));
    const scope = (selected: string[]) => ({
      access,
      selected,
      memberships: [],
    });

    const only = await loadTeam(
      createServiceCtxForTest(shared.actor, {
        tenants: scope([a.tenantId]),
        org: sharedOrg,
      }),
    );
    const onlyShared = only.find((p) => p.id === shared.actor.personnelId);
    expect(onlyShared?.tenants.map((t) => t.id)).toEqual([a.tenantId]);
    expect(onlyShared?.products).toHaveLength(1);
    expect(only.map((p) => p.id)).not.toContain(b.staff1.actor.personnelId);

    const both = await loadTeam(
      createServiceCtxForTest(shared.actor, {
        tenants: scope([a.tenantId, b.tenantId]),
        org: sharedOrg,
      }),
    );
    const bothShared = both.find((p) => p.id === shared.actor.personnelId);
    expect([...(bothShared?.tenants.map((t) => t.id) ?? [])].sort()).toEqual(
      [a.tenantId, b.tenantId].sort(),
    );
    expect(bothShared?.products).toHaveLength(2);
    const bothIds = both.map((p) => p.id);
    expect(bothIds).toContain(a.staff1.actor.personnelId);
    expect(bothIds).toContain(b.staff1.actor.personnelId);
  });
});

/** Sertifikasi langsung ke D1, dengan penerbit unik supaya mudah dicari. */
async function insertCertification(
  personnelId: string,
  options: { productId?: string; expiry?: string | null } = {},
): Promise<{ id: string; issuer: string }> {
  const suffix = crypto.randomUUID().slice(0, 8);
  const id = `crt_iso_${suffix}`;
  const issuer = `Penerbit Iso ${suffix}`;
  const now = Date.now();
  await getDb(env)
    .insert(schema.certifications)
    .values({
      id,
      personnelId,
      issuer,
      productId: options.productId ?? null,
      name: `Sertifikasi Iso ${suffix}`,
      kind: "certification",
      status: "pass",
      date: jakartaOffset(-30),
      expiry: options.expiry ?? null,
      createdAt: now,
      updatedAt: now,
    });
  return { id, issuer };
}

/**
 * Fixture sertifikasi tambahan (design "Suite anti bocor", baris
 * certifications.ts): (a) personnel nonaktif dengan Keanggotaan_Terakhir di B,
 * (b) staff pindah A ke B lalu resign, (c) staff pindah B ke A lalu resign.
 * Semua sertifikasi punya expiry dalam 30 hari supaya ikut panel expiring.
 */
async function buildCertificationFixture() {
  const { a, b } = await buildTwoTenantFixture();
  const expiry = jakartaOffset(10);
  // Manager A atasan semua personnel tambahan, supaya yang tersembunyi hanya
  // karena aturan Tenant (bukan karena di luar jangkauan organisasi).
  const underManagerA = (personnelId: string) =>
    getDb(env)
      .update(schema.personnel)
      .set({ supervisorId: a.manager.actor.personnelId })
      .where(eq(schema.personnel.id, personnelId));

  const resignedB = await createTestActor({
    role: "staff",
    memberships: [{ tenantId: b.tenantId }],
  });
  await resignPersonnel(resignedB.actor.personnelId);
  await underManagerA(resignedB.actor.personnelId);

  const movedToB = await createTestActor({
    role: "staff",
    memberships: [{ tenantId: a.tenantId }],
  });
  await moveMembership(movedToB.actor.personnelId, a.tenantId, b.tenantId);
  await resignPersonnel(movedToB.actor.personnelId);
  await underManagerA(movedToB.actor.personnelId);

  const movedToA = await createTestActor({
    role: "staff",
    memberships: [{ tenantId: b.tenantId }],
  });
  await moveMembership(movedToA.actor.personnelId, b.tenantId, a.tenantId);
  await resignPersonnel(movedToA.actor.personnelId);
  await underManagerA(movedToA.actor.personnelId);

  const certA = await insertCertification(a.staff1.actor.personnelId, {
    expiry,
  });
  const certB = await insertCertification(b.staff1.actor.personnelId, {
    expiry,
  });
  const certResignedB = await insertCertification(resignedB.actor.personnelId, {
    expiry,
  });
  const certMovedToB = await insertCertification(movedToB.actor.personnelId, {
    expiry,
  });
  const certMovedToA = await insertCertification(movedToA.actor.personnelId, {
    expiry,
  });
  return {
    a,
    b,
    certA,
    certB,
    certResignedB,
    certMovedToB,
    certMovedToA,
    hidden: [certB, certResignedB, certMovedToB],
  };
}

describe("Anti bocor: certifications.ts", () => {
  it("daftar, expiring, dan penerbit tanpa sertifikasi B, (a), dan (b); (c) terlihat di A tepat sekali", async () => {
    const fx = await buildCertificationFixture();
    const before = await snapshotSide(fx.b);
    const adminA = await createTestActor({ role: "manager", isAdmin: true });
    const hiddenIds = [fx.b.certificationId, ...fx.hidden.map((c) => c.id)];

    for (const actor of [fx.a.staff1, fx.a.manager, fx.a.tenantAdmin, adminA]) {
      const opts = scoped(actor, fx.a.tenantId);
      const list = await readJson<CertificationListResponse>(
        await api("GET", "/certifications", opts),
      );
      const ids = list.items.map((item) => item.id);
      // Staff hanya melihat sertifikasi miliknya; manager A dan admin melihat semua A.
      const seesOwn = actor !== fx.a.tenantAdmin;
      const seesAll = actor === fx.a.manager || actor === adminA;
      if (seesOwn) {
        expect(ids).toContain(fx.a.certificationId);
        expect(ids).toContain(fx.certA.id);
      }
      expect(ids.filter((id) => id === fx.certMovedToA.id)).toHaveLength(
        seesAll ? 1 : 0,
      );
      for (const id of hiddenIds) expect(ids).not.toContain(id);
      const movedToA = list.items.find(
        (item) => item.id === fx.certMovedToA.id,
      );
      if (seesAll) {
        expect(movedToA?.tenants.map((t) => t.id)).toEqual([fx.a.tenantId]);
      }

      const byOwnerB = await readJson<CertificationListResponse>(
        await api(
          "GET",
          `/certifications?tps=${fx.b.staff1.actor.personnelId}`,
          opts,
        ),
      );
      expect(byOwnerB.items).toHaveLength(0);

      const expiring = await listExpiringCertifications(
        createServiceCtxForTest(actor.actor, {
          org: await loadOrgScope(actor.actor),
        }),
        { withinDays: 30, limit: 100 },
      );
      const expiringIds = expiring.map((item) => item.id);
      if (seesOwn) expect(expiringIds).toContain(fx.certA.id);
      if (seesAll) expect(expiringIds).toContain(fx.certMovedToA.id);
      for (const id of hiddenIds) expect(expiringIds).not.toContain(id);

      const issuers = await readJson<string[]>(
        await api("GET", "/certifications/issuers", opts),
      );
      if (seesAll) expect(issuers).toContain(fx.certMovedToA.issuer);
      for (const cert of fx.hidden) expect(issuers).not.toContain(cert.issuer);
    }

    expect(await snapshotSide(fx.b)).toEqual(before);
  });

  it("ubah dan hapus sertifikasi B, (a), dan (b) dibalas 404 tanpa perubahan", async () => {
    const fx = await buildCertificationFixture();
    const adminA = await createTestActor({ role: "manager", isAdmin: true });
    const targets = [fx.b.certificationId, ...fx.hidden.map((c) => c.id)];
    const rowsBefore = await getDb(env)
      .select()
      .from(schema.certifications)
      .where(inArray(schema.certifications.id, targets));

    for (const actor of [fx.a.manager, fx.a.tenantAdmin, adminA]) {
      const opts = scoped(actor, fx.a.tenantId);
      for (const id of targets) {
        const patched = await api("PATCH", `/certifications/${id}`, {
          ...opts,
          body: { name: "Diubah dari A" },
        });
        expect(patched.status).toBe(404);
        const deleted = await api("DELETE", `/certifications/${id}`, opts);
        expect(deleted.status).toBe(404);
      }
    }

    const rowsAfter = await getDb(env)
      .select()
      .from(schema.certifications)
      .where(inArray(schema.certifications.id, targets));
    expect(rowsAfter).toEqual(rowsBefore);
  });

  it("create untuk staff B atau dengan produk B dibalas 400", async () => {
    const { a, b } = await buildTwoTenantFixture();
    const before = await snapshotSide(b);
    const adminA = await createTestActor({ role: "manager", isAdmin: true });
    const body = {
      issuer: "PearsonVue",
      name: "Sertifikasi Anti Bocor",
      kind: "certification",
      status: "planned",
      date: jakartaOffset(0),
    };

    for (const actor of [a.manager, a.tenantAdmin, adminA]) {
      const opts = scoped(actor, a.tenantId);
      // Staff (Admin_Tenant) tidak bisa memilih personnel lain; personnel_id
      // diabaikan dan sertifikasi jadi milik dirinya, jadi tidak menyentuh B.
      if (actor !== a.tenantAdmin) {
        const forB = await api("POST", "/certifications", {
          ...opts,
          body: { ...body, personnel_id: b.staff1.actor.personnelId },
        });
        expect(forB.status).toBe(400);
        expect((await readJson<ErrorBody>(forB)).error.fields).toHaveProperty(
          "personnel_id",
        );
      }

      const productB = await api("POST", "/certifications", {
        ...opts,
        body: {
          ...body,
          personnel_id: a.staff1.actor.personnelId,
          product_id: b.productId,
        },
      });
      expect(productB.status).toBe(400);
      expect((await readJson<ErrorBody>(productB)).error.fields).toHaveProperty(
        "product_id",
      );
    }

    const ownProductB = await api("POST", "/certifications", {
      ...scoped(a.staff1, a.tenantId),
      body: { ...body, product_id: b.productId },
    });
    expect(ownProductB.status).toBe(400);

    expect(await snapshotSide(b)).toEqual(before);
  });

  it("produk lama dari Tenant lain tetap tampil dan boleh dipertahankan (Req 8.6)", async () => {
    const { a, b } = await buildTwoTenantFixture();
    // Staff B punya sertifikasi dengan produk B, lalu pindah ke A.
    const mover = b.staff2;
    await getDb(env)
      .update(schema.personnel)
      .set({ supervisorId: a.manager.actor.personnelId })
      .where(eq(schema.personnel.id, mover.actor.personnelId));
    const cert = await insertCertification(mover.actor.personnelId, {
      productId: b.productId,
    });
    await moveMembership(mover.actor.personnelId, b.tenantId, a.tenantId);
    const otherProductB = await insertProduct({ tenantId: b.tenantId });
    const opts = scoped(a.manager, a.tenantId);

    const list = await readJson<CertificationListResponse>(
      await api("GET", `/certifications?tps=${mover.actor.personnelId}`, opts),
    );
    const shown = list.items.find((item) => item.id === cert.id);
    expect(shown?.product?.id).toBe(b.productId);
    expect(shown?.product?.name).toBeTruthy();

    const kept = await api("PATCH", `/certifications/${cert.id}`, {
      ...opts,
      body: { name: "Nama baru", product_id: b.productId },
    });
    expect(kept.status).toBe(200);
    const keptView = await readJson<CertificationView>(kept);
    expect(keptView.product?.id).toBe(b.productId);
    expect(keptView.name).toBe("Nama baru");

    const swapped = await api("PATCH", `/certifications/${cert.id}`, {
      ...opts,
      body: { product_id: otherProductB },
    });
    expect(swapped.status).toBe(400);

    const toA = await api("PATCH", `/certifications/${cert.id}`, {
      ...opts,
      body: { product_id: a.productId },
    });
    expect(toA.status).toBe(200);
  });
});

async function reportVia(
  opts: ReturnType<typeof scoped> | { cookie: string },
  query: string,
): Promise<ReportSummary> {
  const response = await api("GET", `/reports/summary?${query}`, opts);
  expect(response.status).toBe(200);
  return readJson<ReportSummary>(response);
}

describe("Anti bocor: reports.ts", () => {
  it("ALL dan bulan sama dengan dataset A saja, termasuk tps staff B, dan B tidak berubah", async () => {
    // A baru (bukan TPS 1), supaya data test lain tidak ikut terhitung.
    const tenantA = await insertTenant();
    const { a, b } = await buildTwoTenantFixture({ tenantAId: tenantA });
    const before = await snapshotSide(b);
    const adminA = await createTestActor({ role: "manager", isAdmin: true });

    // Dataset A saja (fixture: 1 project open presentation 2026-05-04, 1
    // aktivitas 2026-05-05, 1 sertifikasi pass tanggal 2026-04-01), dihitung
    // tangan. Data B berbentuk sama, jadi data B yang bocor menggandakan angka.
    const kpiAll = {
      projects_handled: 1,
      close_won: 0,
      close_lost: 0,
      poc: 0,
      bundle: 0,
      pipeline_count: 1,
      win_rate: null,
    };
    const staffIds = [
      a.staff1.actor.personnelId,
      a.staff2.actor.personnelId,
      a.tenantAdmin.actor.personnelId,
    ].sort();

    // Manager A (atasan staff A) dan admin melihat seluruh dataset A.
    for (const actor of [a.manager, adminA]) {
      const opts = scoped(actor, a.tenantId);

      const all = await reportVia(opts, "month=ALL");
      expect(all.kpi).toMatchObject(kpiAll);
      expect(all.funnel.find((f) => f.stage === "presentation")?.count).toBe(1);
      expect(all.breakdown.total.projects_handled).toBe(1);
      expect(all.breakdown.rows.map((r) => r.personnel.id).sort()).toEqual(
        staffIds,
      );
      expect(all.cert_recap.total).toMatchObject({
        certification: 1,
        certification_passed: 1,
        training: 0,
      });
      expect(all.attention.stale.map((p) => p.id)).toEqual([a.projectId]);
      expect(all.productivity.series.map((s) => s.personnel_id).sort()).toEqual(
        staffIds,
      );
      expect(
        all.productivity.series.reduce(
          (sum, s) => sum + s.counts.reduce((x, y) => x + y, 0),
          0,
        ),
      ).toBe(0);

      const may = await reportVia(opts, "month=2026-05");
      expect(may.kpi.projects_handled).toBe(1);
      expect(may.funnel.find((f) => f.stage === "presentation")?.count).toBe(1);
      expect(may.cert_recap.total.certification).toBe(0);
      const mayRow = may.breakdown.rows.find(
        (r) => r.personnel.id === a.staff1.actor.personnelId,
      );
      expect(mayRow?.projects_handled).toBe(1);
      expect(
        may.productivity.series
          .find((s) => s.personnel_id === a.staff1.actor.personnelId)
          ?.counts.reduce((x, y) => x + y, 0),
      ).toBe(1);

      const april = await reportVia(opts, "month=2026-04");
      expect(april.kpi.projects_handled).toBe(0);
      expect(april.cert_recap.total.certification).toBe(1);

      // tps = staff B: tidak ada baris dan tidak ada angka dari B.
      const byStaffB = await reportVia(
        opts,
        `month=ALL&tps=${b.staff1.actor.personnelId}`,
      );
      expect(byStaffB.kpi.projects_handled).toBe(0);
      expect(byStaffB.kpi.pipeline_count).toBe(0);
      expect(byStaffB.breakdown.rows).toEqual([]);
      expect(byStaffB.cert_recap.total.certification).toBe(0);
      expect(byStaffB.attention.stale).toEqual([]);
      const mayStaffB = await reportVia(
        opts,
        `month=2026-05&tps=${b.staff1.actor.personnelId}`,
      );
      expect(mayStaffB.kpi.projects_handled).toBe(0);
      expect(mayStaffB.breakdown.rows).toEqual([]);
    }

    // Staff hanya melihat datanya sendiri: tidak ada angka B, dan tps B kosong.
    for (const [actor, ownProjects] of [
      [a.staff1, 1],
      [a.tenantAdmin, 0],
    ] as const) {
      const opts = scoped(actor, a.tenantId);
      const own = await reportVia(opts, "month=ALL");
      expect(own.kpi.projects_handled).toBe(ownProjects);
      expect(own.breakdown.total.projects_handled).toBe(ownProjects);
      const byStaffB = await reportVia(
        opts,
        `month=ALL&tps=${b.staff1.actor.personnelId}`,
      );
      expect(byStaffB.kpi.projects_handled).toBe(0);
      expect(byStaffB.breakdown.rows).toEqual([]);
      expect(byStaffB.cert_recap.total.certification).toBe(0);
      expect(byStaffB.attention.stale).toEqual([]);
    }

    // Dengan kedua Tenant dipilih, angka B ikut terhitung (kontrol).
    const both = await reportVia(
      {
        cookie: adminA.cookie,
        headers: { [TENANT_HEADER]: `${a.tenantId},${b.tenantId}` },
      },
      "month=ALL",
    );
    expect(both.kpi.projects_handled).toBe(2);
    expect(both.cert_recap.total.certification).toBe(2);

    expect(await snapshotSide(b)).toEqual(before);
  });

  it("Dashboard Saya: staff hanya melihat Tenant sendiri, Admin_Global non-Anggota mendapat data kosong", async () => {
    const tenantA = await insertTenant();
    const { a, b } = await buildTwoTenantFixture({ tenantAId: tenantA });
    const adminA = await createTestActor({ role: "manager", isAdmin: true });

    const mine = await reportVia(
      scoped(a.staff1, a.tenantId),
      `month=ALL&tps=${a.staff1.actor.personnelId}`,
    );
    expect(mine.kpi.projects_handled).toBe(1);
    expect(mine.breakdown.rows.map((r) => r.personnel.id)).toEqual([
      a.staff1.actor.personnelId,
    ]);

    // Admin_Global bukan Anggota A atau B: irisan kosong (MT-11).
    const adminOwn = await reportVia(
      scoped(adminA, a.tenantId),
      `month=ALL&tps=${adminA.actor.personnelId}`,
    );
    expect(adminOwn.kpi.projects_handled).toBe(0);
    expect(adminOwn.breakdown.rows).toEqual([]);

    // Staff A dengan pilihan [A,B] tidak mendapat data B walau tps = diri sendiri.
    const staffBothScope = await reportSummary(
      createServiceCtxForTest(a.staff1.actor, {
        tenants: {
          access: [],
          selected: [a.tenantId, b.tenantId],
          memberships: [{ tenantId: a.tenantId, isTenantAdmin: false }],
        },
      }),
      { month: "ALL", tps: a.staff1.actor.personnelId },
    );
    expect(staffBothScope.kpi.projects_handled).toBe(1);
  });
});

// ---------------------------------------------------------------------------
// Data_Bersama (customers.ts, sales-people.ts) dan kotak saran (suggestions.ts)
// ---------------------------------------------------------------------------

/** Project langsung ke D1 untuk customer dan sales bersama, milik `side`. */
async function insertSharedProject(
  side: TenantSide,
  customerId: string,
  salesPersonId: string,
): Promise<string> {
  const now = Date.now();
  const id = `prj_sh_${crypto.randomUUID().slice(0, 8)}`;
  const owner = side.staff1.actor.personnelId;
  await getDb(env).insert(schema.projects).values({
    id,
    customerId,
    salesPersonId,
    ownerId: owner,
    currentStage: "presentation",
    createdBy: owner,
    createdAt: now,
    updatedAt: now,
    tenantId: side.tenantId,
  });
  return id;
}

async function createCustomerVia(actor: TestActor): Promise<CustomerView> {
  const response = await api("POST", "/customers", {
    cookie: actor.cookie,
    body: { name: `Bersama ${crypto.randomUUID().slice(0, 8)}` },
  });
  return (await readJson<FindOrCreateResult<CustomerView>>(response)).item;
}

async function createSharedSales(actor: TestActor): Promise<SalesPersonView> {
  const response = await api("POST", "/sales-people", {
    cookie: actor.cookie,
    body: {
      name: `Sales Bersama ${crypto.randomUUID().slice(0, 8)}`,
      division_id: "div_ci",
    },
  });
  return (await readJson<FindOrCreateResult<SalesPersonView>>(response)).item;
}

describe("Anti bocor: customers.ts dan sales-people.ts", () => {
  it("customer dan sales yang dipakai project A dan B: tampilan actor A tanpa project B", async () => {
    const { a, b } = await buildTwoTenantFixture();
    const adminA = await createTestActor({ role: "manager", isAdmin: true });
    const customer = await createCustomerVia(adminA);
    const sales = await createSharedSales(adminA);
    const projectA = await insertSharedProject(a, customer.id, sales.id);
    const projectB = await insertSharedProject(b, customer.id, sales.id);
    const before = await snapshotSide(b);

    for (const actor of [a.staff1, a.manager, a.tenantAdmin, adminA]) {
      const opts = scoped(actor, a.tenantId);

      // Pencarian tetap global: customer dan sales terlihat, tanpa field hitungan.
      const customers = await readJson<CustomerView[]>(
        await api(
          "GET",
          `/customers?q=${encodeURIComponent(customer.name)}`,
          opts,
        ),
      );
      expect(customers.map((c) => c.id)).toEqual([customer.id]);
      expect(Object.keys(customers[0] ?? {}).sort()).toEqual([
        "created_at",
        "id",
        "name",
        "normalized_name",
        "updated_at",
      ]);
      const salesList = await readJson<SalesPersonView[]>(
        await api(
          "GET",
          `/sales-people?q=${encodeURIComponent(sales.name)}`,
          opts,
        ),
      );
      expect(salesList.map((s) => s.id)).toEqual([sales.id]);
      expect(Object.keys(salesList[0] ?? {}).sort()).toEqual([
        "created_at",
        "division",
        "id",
        "name",
        "normalized_name",
        "updated_at",
      ]);

      // Project yang memakai customer itu hanya milik A.
      const projects = await readJson<ProjectListResponse>(
        await api(
          "GET",
          `/projects?q=${encodeURIComponent(customer.name)}`,
          opts,
        ),
      );
      const ids = projects.items.map((item) => item.id);
      // Admin_Tenant ber-role staff tidak melihat project milik staff lain.
      if (actor !== a.tenantAdmin) expect(ids).toContain(projectA);
      expect(ids).not.toContain(projectB);
    }

    expect(await snapshotSide(b)).toEqual(before);
  });

  it("merge customer dan sales dengan project di 2 Tenant memindahkan semua relasi, audit tenant_id NULL, moved_projects menghitung semua Tenant (Req 5.4)", async () => {
    const { a, b } = await buildTwoTenantFixture();
    const adminA = await createTestActor({ role: "manager", isAdmin: true });
    const sourceCustomer = await createCustomerVia(adminA);
    const targetCustomer = await createCustomerVia(adminA);
    const sourceSales = await createSharedSales(adminA);
    const targetSales = await createSharedSales(adminA);
    const projectA = await insertSharedProject(
      a,
      sourceCustomer.id,
      sourceSales.id,
    );
    const projectB = await insertSharedProject(
      b,
      sourceCustomer.id,
      sourceSales.id,
    );

    // Admin dengan Pilihan [A] saja tetap memindahkan relasi Tenant B.
    const customerMerge = await api(
      "POST",
      `/customers/${sourceCustomer.id}/merge`,
      { ...scoped(adminA, a.tenantId), body: { into_id: targetCustomer.id } },
    );
    expect(customerMerge.status).toBe(200);
    const salesMerge = await api(
      "POST",
      `/sales-people/${sourceSales.id}/merge`,
      { ...scoped(adminA, a.tenantId), body: { into_id: targetSales.id } },
    );
    expect(salesMerge.status).toBe(200);

    const db = getDb(env);
    const moved = await db
      .select({
        id: schema.projects.id,
        customerId: schema.projects.customerId,
        salesPersonId: schema.projects.salesPersonId,
        tenantId: schema.projects.tenantId,
      })
      .from(schema.projects)
      .where(inArray(schema.projects.id, [projectA, projectB]));
    expect(moved).toHaveLength(2);
    for (const row of moved) {
      expect(row.customerId).toBe(targetCustomer.id);
      expect(row.salesPersonId).toBe(targetSales.id);
    }
    // Tenant project tidak berubah.
    expect(moved.find((r) => r.id === projectA)?.tenantId).toBe(a.tenantId);
    expect(moved.find((r) => r.id === projectB)?.tenantId).toBe(b.tenantId);

    const customerAudit = (
      await auditRowsFor("customer", sourceCustomer.id)
    ).find((row) => row.action === "merge");
    expect(customerAudit?.tenantId).toBeNull();
    expect(JSON.parse(customerAudit?.changesJson ?? "{}")).toMatchObject({
      into_id: targetCustomer.id,
      moved_projects: 2,
    });
    const salesAudit = (
      await auditRowsFor("sales_person", sourceSales.id)
    ).find((row) => row.action === "merge");
    expect(salesAudit?.tenantId).toBeNull();
    expect(JSON.parse(salesAudit?.changesJson ?? "{}")).toMatchObject({
      into_id: targetSales.id,
      moved_projects: 2,
    });
  });

  it("rename dan merge oleh non Admin_Global dibalas 403 dan tidak mengubah apa pun", async () => {
    const { a, b } = await buildTwoTenantFixture();
    const adminA = await createTestActor({ role: "manager", isAdmin: true });
    const customer = await createCustomerVia(adminA);
    const other = await createCustomerVia(adminA);
    const sales = await createSharedSales(adminA);
    const otherSales = await createSharedSales(adminA);
    const projectB = await insertSharedProject(b, customer.id, sales.id);
    const auditBefore = (await allAuditRows()).length;

    for (const actor of [a.staff1, a.manager, a.tenantAdmin]) {
      const opts = scoped(actor, a.tenantId);
      const calls = [
        api("PATCH", `/customers/${customer.id}`, {
          ...opts,
          body: { name: "Ganti Nama" },
        }),
        api("POST", `/customers/${customer.id}/merge`, {
          ...opts,
          body: { into_id: other.id },
        }),
        api("PATCH", `/sales-people/${sales.id}`, {
          ...opts,
          body: { name: "Ganti Nama" },
        }),
        api("POST", `/sales-people/${sales.id}/merge`, {
          ...opts,
          body: { into_id: otherSales.id },
        }),
      ];
      for (const response of await Promise.all(calls)) {
        expect(response.status).toBe(403);
      }
    }

    const [row] = await getDb(env)
      .select({ customerId: schema.projects.customerId })
      .from(schema.projects)
      .where(eq(schema.projects.id, projectB));
    expect(row?.customerId).toBe(customer.id);
    expect((await allAuditRows()).length).toBe(auditBefore);
  });
});

async function suggestionsFor(actor: TestActor): Promise<SuggestionView[]> {
  const response = await api("GET", "/suggestions", { cookie: actor.cookie });
  expect(response.status).toBe(200);
  return readJson<SuggestionView[]>(response);
}

describe("Anti bocor: suggestions.ts", () => {
  it("daftar dan ubah status saran oleh non admin dibalas 403", async () => {
    const { a } = await buildTwoTenantFixture();
    const adminA = await createTestActor({ role: "manager", isAdmin: true });
    const created = await api("POST", "/suggestions", {
      ...scoped(a.staff1, a.tenantId),
      body: { title: "Saran uji", body: "Isi saran uji." },
    });
    expect(created.status).toBe(201);
    const { id } = await readJson<{ id: string }>(created);

    for (const actor of [a.staff1, a.manager, a.tenantAdmin]) {
      const opts = scoped(actor, a.tenantId);
      expect((await api("GET", "/suggestions", opts)).status).toBe(403);
      const patch = await api("PATCH", `/suggestions/${id}`, {
        ...opts,
        body: { status: "rejected" },
      });
      expect(patch.status).toBe(403);
    }
    expect(
      (await suggestionsFor(adminA)).find((s) => s.id === id)?.status,
    ).toBe("new");
  });

  it("snapshot berisi Pilihan_Tenant pengirim, audit tenant_id NULL (Req 14.2)", async () => {
    const tenantA = await insertTenant({ name: "Tim Alfa" });
    const tenantB = await insertTenant({ name: "Tim Beta" });
    const admin = await createTestActor({ role: "manager", isAdmin: true });
    const memberA = await createTestActor({
      role: "staff",
      memberships: [{ tenantId: tenantA }],
    });

    const fromMember = await api("POST", "/suggestions", {
      ...scoped(memberA, tenantA),
      body: { title: "Dari anggota A", body: "Isi." },
    });
    expect(fromMember.status).toBe(201);
    const memberId = (await readJson<{ id: string }>(fromMember)).id;

    const fromAdmin = await api("POST", "/suggestions", {
      cookie: admin.cookie,
      headers: { [TENANT_HEADER]: `${tenantA},${tenantB}` },
      body: { title: "Dari admin dua tim", body: "Isi." },
    });
    expect(fromAdmin.status).toBe(201);
    const adminSuggestionId = (await readJson<{ id: string }>(fromAdmin)).id;

    const rows = await getDb(env)
      .select({
        id: schema.suggestions.id,
        json: schema.suggestions.senderTenantsJson,
      })
      .from(schema.suggestions)
      .where(inArray(schema.suggestions.id, [memberId, adminSuggestionId]));
    expect(
      JSON.parse(rows.find((r) => r.id === memberId)?.json ?? "null"),
    ).toEqual([{ id: tenantA, name: "Tim Alfa" }]);
    expect(
      JSON.parse(rows.find((r) => r.id === adminSuggestionId)?.json ?? "null"),
    ).toEqual([
      { id: tenantA, name: "Tim Alfa" },
      { id: tenantB, name: "Tim Beta" },
    ]);

    const list = await suggestionsFor(admin);
    expect(list.find((s) => s.id === memberId)?.sender_tenants).toEqual([
      { id: tenantA, name: "Tim Alfa" },
    ]);
    expect(
      list.find((s) => s.id === adminSuggestionId)?.sender_tenants,
    ).toEqual([
      { id: tenantA, name: "Tim Alfa" },
      { id: tenantB, name: "Tim Beta" },
    ]);
    for (const id of [memberId, adminSuggestionId]) {
      const create = (await auditRowsFor("suggestion", id)).find(
        (row) => row.action === "create",
      );
      expect(create?.tenantId).toBeNull();
    }
  });

  it("view memakai nama Tenant terbaru, dan fallback ke snapshot jika Tenant tidak ada (Req 14.3)", async () => {
    const tenant = await insertTenant({ name: "Tim Lama" });
    const admin = await createTestActor({ role: "manager", isAdmin: true });
    const response = await api("POST", "/suggestions", {
      cookie: admin.cookie,
      headers: { [TENANT_HEADER]: tenant },
      body: { title: "Saran rename", body: "Isi." },
    });
    expect(response.status).toBe(201);
    const { id } = await readJson<{ id: string }>(response);

    const db = getDb(env);
    await db
      .update(schema.tenants)
      .set({ name: "Tim Baru" })
      .where(eq(schema.tenants.id, tenant));
    expect(
      (await suggestionsFor(admin)).find((s) => s.id === id)?.sender_tenants,
    ).toEqual([{ id: tenant, name: "Tim Baru" }]);

    await db.delete(schema.tenants).where(eq(schema.tenants.id, tenant));
    expect(
      (await suggestionsFor(admin)).find((s) => s.id === id)?.sender_tenants,
    ).toEqual([{ id: tenant, name: "Tim Lama" }]);
  });
});

describe("Anti bocor: recent-changes.ts", () => {
  it("summarizeRecentChanges dengan pilihan [A] tanpa entri B", async () => {
    const { a, b } = await buildTwoTenantFixture();
    const today = jakartaOffset(0);
    const certBody = {
      issuer: "PearsonVue",
      name: "Sertifikasi Recent",
      kind: "certification",
      status: "planned",
      date: today,
    };
    const activityBody = (personnelId: string) => ({
      personnel_id: personnelId,
      type_id: "meeting",
      date: today,
      summary: "Perubahan recent",
    });

    // Perubahan di B: aktivitas oleh manager B, sertifikasi oleh staff B.
    expect(
      (
        await api("POST", "/activities", {
          ...scoped(b.manager, b.tenantId),
          body: activityBody(b.staff1.actor.personnelId),
        })
      ).status,
    ).toBe(201);
    expect(
      (
        await api("POST", "/certifications", {
          ...scoped(b.staff2, b.tenantId),
          body: certBody,
        })
      ).status,
    ).toBe(201);
    // Perubahan di A sebagai pembanding.
    expect(
      (
        await api("POST", "/activities", {
          ...scoped(a.manager, a.tenantId),
          body: activityBody(a.staff1.actor.personnelId),
        })
      ).status,
    ).toBe(201);
    expect(
      (
        await api("POST", "/certifications", {
          ...scoped(a.staff2, a.tenantId),
          body: certBody,
        })
      ).status,
    ).toBe(201);

    const rows = await summarizeRecentChanges(
      createServiceCtxForTest(a.manager.actor, {
        org: await loadOrgScope(a.manager.actor),
      }),
      { from: today, to: today },
    );
    const actors = new Set(rows.map((row) => row.actorId));
    expect(actors).toContain(a.manager.actor.personnelId);
    expect(actors).toContain(a.staff2.actor.personnelId);
    for (const idB of personIds(b)) expect(actors).not.toContain(idB);

    const aRows = rows.filter(
      (row) => row.actorId === a.manager.actor.personnelId,
    );
    expect(aRows.map((row) => row.entity)).toEqual(["activity"]);

    // Pilihan [A, B] oleh GM (jangkauan semua non-admin): entri B ikut dihitung.
    const gm = await createTestActor({ role: "gm" });
    const both = await summarizeRecentChanges(
      createServiceCtxForTest(gm.actor, {
        org: await loadOrgScope(gm.actor),
        tenants: {
          access: [],
          selected: [a.tenantId, b.tenantId],
          memberships: [],
        },
      }),
      { from: today, to: today },
    );
    const bothActors = new Set(both.map((row) => row.actorId));
    expect(bothActors).toContain(b.manager.actor.personnelId);
    expect(bothActors).toContain(b.staff2.actor.personnelId);
  });
});

// ---------------------------------------------------------------------------
// Asisten AI dan Google (task 15)
// ---------------------------------------------------------------------------

const execOptions = { toolCallId: "test", messages: [] } as never;

/** TenantScope untuk ctx AI: actor Anggota semua Tenant di `memberOf`. */
function aiScope(selected: string[], memberOf: string[] = selected) {
  const scope: TenantScope = {
    access: memberOf.map((id) => ({ id, name: id })),
    selected,
    memberships: memberOf.map((tenantId) => ({
      tenantId,
      isTenantAdmin: false,
    })),
  };
  return scope;
}

async function aiCtx(
  actor: TestActor,
  selected: string[],
  memberOf?: string[],
): Promise<ServiceCtx> {
  return createServiceCtxForTest(actor.actor, {
    source: "ai",
    tenants: aiScope(selected, memberOf),
    org: await loadOrgScope(actor.actor),
  });
}

async function setAiModel(actor: TestActor): Promise<void> {
  await getDb(env)
    .insert(schema.appSettings)
    .values({
      key: "ai_model",
      valueJson: JSON.stringify("vendor/model-tes"),
      updatedAt: Date.now(),
      updatedBy: actor.actor.personnelId,
    })
    .onConflictDoUpdate({
      target: schema.appSettings.key,
      set: { valueJson: JSON.stringify("vendor/model-tes") },
    });
}

function chatUserTurn(threadId: string, text: string): ChatRequest {
  return {
    thread_id: threadId,
    message: {
      id: crypto.randomUUID(),
      role: "user",
      parts: [{ type: "text", text }],
    },
  };
}

async function runChat(
  ctx: ServiceCtx,
  body: ChatRequest,
  model: ReturnType<typeof scriptedModel>["model"],
): Promise<void> {
  const pending: Promise<unknown>[] = [];
  const response = await handleChat({
    ctx,
    env,
    body,
    waitUntil: (p) => {
      pending.push(p);
    },
    deps: { createModel: () => model },
  });
  await response.text();
  await Promise.all(pending);
}

type StoredPart = Record<string, unknown>;

async function lastAssistantParts(threadId: string): Promise<StoredPart[]> {
  const rows = await getDb(env)
    .select()
    .from(schema.chatMessages)
    .where(eq(schema.chatMessages.threadId, threadId));
  const last = rows
    .filter((row) => row.role === "assistant")
    .sort((x, y) => x.createdAt - y.createdAt)
    .at(-1);
  if (!last) throw new Error("pesan assistant tidak ditemukan");
  return JSON.parse(last.partsJson) as StoredPart[];
}

/** Giliran 1 (usulan add_stage di bawah `proposeCtx`), lalu giliran approval di bawah `approveCtx`. */
async function proposeAndApprove(
  proposeCtx: ServiceCtx,
  approveCtx: ServiceCtx,
  projectId: string,
): Promise<StoredPart | undefined> {
  const threadId = crypto.randomUUID();
  await runChat(
    proposeCtx,
    chatUserTurn(threadId, "tambah stage"),
    scriptedModel([
      toolCallStep("add_stage", {
        project_id: projectId,
        stage: "sizing",
        date: jakartaToday(),
      }),
    ]).model,
  );
  const part = (await lastAssistantParts(threadId)).find(
    (p) => p.type === "tool-add_stage",
  );
  const approvalId = (part?.approval as { id: string } | undefined)?.id;
  expect(approvalId).toBeDefined();
  await runChat(
    approveCtx,
    {
      thread_id: threadId,
      approvals: [{ approval_id: approvalId ?? "", approved: true }],
    },
    scriptedModel([textStep("selesai")]).model,
  );
  return (await lastAssistantParts(threadId)).find(
    (p) => p.type === "tool-add_stage",
  );
}

async function stagesOf(projectId: string) {
  return getDb(env)
    .select()
    .from(schema.projectStages)
    .where(eq(schema.projectStages.projectId, projectId));
}

describe("Anti bocor: ai/tools/db.ts", () => {
  it("search_projects dan get_project: tanpa data B, tps_email dan produk B tidak ditemukan", async () => {
    const { a, b } = await buildTwoTenantFixture();
    const ctx = await aiCtx(a.manager, [a.tenantId]);
    const tools = createDbTools(ctx, await loadTeam(ctx));
    const before = await snapshotSide(b);

    const search = await tools.search_projects.execute?.(
      { status: "all", limit: 20 },
      execOptions,
    );
    expect(search).toMatchObject({ ok: true });
    const text = JSON.stringify(search);
    expect(text).toContain(a.projectId);
    expect(text).not.toContain(b.projectId);

    expect(
      await tools.search_projects.execute?.(
        { status: "all", limit: 20, tps_email: b.staff1.actor.email },
        execOptions,
      ),
    ).toMatchObject({ ok: false, code: "not_found" });

    const [productB] = await getDb(env)
      .select({ name: schema.products.name })
      .from(schema.products)
      .where(eq(schema.products.id, b.productId));
    expect(
      await tools.search_projects.execute?.(
        { status: "all", limit: 20, product: productB?.name },
        execOptions,
      ),
    ).toMatchObject({ ok: false, code: "not_found" });

    const own = await tools.get_project.execute?.(
      { project_id: a.projectId },
      execOptions,
    );
    expect(own).toMatchObject({ ok: true });
    // Anggaran query D1 per giliran terbatas, jadi pakai giliran baru.
    const freshTools = createDbTools(ctx, await loadTeam(ctx));
    const foreign = await freshTools.get_project.execute?.(
      { project_id: b.projectId },
      execOptions,
    );
    expect(foreign).toMatchObject({ ok: false, code: "not_found" });
    expect(JSON.stringify(foreign)).not.toContain(b.customerId);
    expect(await snapshotSide(b)).toEqual(before);
  });

  it("funnel_summary dan cert_summary: sama dengan dashboard A, tps_email staff B tidak ditemukan", async () => {
    const { a, b } = await buildTwoTenantFixture();
    const ctx = await aiCtx(a.manager, [a.tenantId]);
    const tools = createDbTools(ctx, await loadTeam(ctx));
    const dashboard = await reportSummary(ctx, { month: "ALL" });

    const funnel = (await tools.funnel_summary.execute?.(
      { month: "all" },
      execOptions,
    )) as Record<string, unknown>;
    expect(funnel).toMatchObject({ ok: true });
    expect(funnel.kpi).toEqual(dashboard.kpi);
    expect(funnel.breakdown).toEqual(dashboard.breakdown);
    expect(JSON.stringify(funnel)).not.toContain(b.staff1.actor.shortName);

    const certs = (await tools.cert_summary.execute?.(
      { month: "all", expiring_within_days: 90 },
      execOptions,
    )) as Record<string, unknown>;
    expect(certs).toMatchObject({ ok: true });
    expect(certs.cert_recap).toEqual(dashboard.cert_recap);
    expect(JSON.stringify(certs)).not.toContain(b.staff1.actor.shortName);

    for (const result of [
      await tools.funnel_summary.execute?.(
        { month: "all", tps_email: b.staff1.actor.email },
        execOptions,
      ),
      await tools.cert_summary.execute?.(
        {
          month: "all",
          tps_email: b.staff1.actor.email,
          expiring_within_days: 90,
        },
        execOptions,
      ),
    ]) {
      expect(result).toMatchObject({ ok: false, code: "not_found" });
    }
  });

  it("recent_changes: tanpa perubahan atau nama B, tps_email staff B tidak ditemukan", async () => {
    const { a, b } = await buildTwoTenantFixture();
    const today = jakartaOffset(0);
    const created = await api("POST", "/activities", {
      ...scoped(b.manager, b.tenantId),
      body: {
        personnel_id: b.staff1.actor.personnelId,
        type_id: "meeting",
        date: today,
        summary: "Perubahan B",
      },
    });
    expect(created.status).toBe(201);

    const ctx = await aiCtx(a.manager, [a.tenantId]);
    const tools = createDbTools(ctx, await loadTeam(ctx));
    const result = await tools.recent_changes.execute?.({}, execOptions);
    expect(result).toMatchObject({ ok: true });
    const text = JSON.stringify(result);
    expect(text).not.toContain(b.manager.actor.shortName);
    expect(text).not.toContain(b.staff1.actor.shortName);

    expect(
      await tools.recent_changes.execute?.(
        { tps_email: b.staff1.actor.email },
        execOptions,
      ),
    ).toMatchObject({ ok: false, code: "not_found" });
  });
});

describe("Anti bocor: ai/tools/write.ts", () => {
  it("add_stage ke project B setelah approval: not_found dan stage tidak tertulis", async () => {
    const { a, b } = await buildTwoTenantFixture();
    await setAiModel(a.manager);
    const before = await snapshotSide(b);
    const ctx = await aiCtx(a.manager, [a.tenantId]);

    const part = await proposeAndApprove(ctx, ctx, b.projectId);

    expect(part?.output).toMatchObject({ ok: false, code: "not_found" });
    expect(await stagesOf(b.projectId)).toHaveLength(1);
    expect(await snapshotSide(b)).toEqual(before);
  });

  it("approval memakai Pilihan_Tenant request approval (Req 4.9)", async () => {
    const { a, b } = await buildTwoTenantFixture();
    const both = await createTestActor({
      role: "manager",
      memberships: [{ tenantId: a.tenantId }, { tenantId: b.tenantId }],
    });
    await setAiModel(both);
    // Manager dua Tenant ini atasan staff B, supaya project B terjangkau
    // dan yang diuji murni aturan Pilihan_Tenant.
    await getDb(env)
      .update(schema.personnel)
      .set({ supervisorId: both.actor.personnelId })
      .where(eq(schema.personnel.id, b.staff1.actor.personnelId));
    const wide = await aiCtx(both, [a.tenantId, b.tenantId]);
    const narrow = await aiCtx(both, [a.tenantId], [a.tenantId, b.tenantId]);

    // Diusulkan saat B terpilih, tetapi approval datang dengan pilihan [A].
    const denied = await proposeAndApprove(wide, narrow, b.projectId);
    expect(denied?.output).toMatchObject({ ok: false, code: "not_found" });
    expect(await stagesOf(b.projectId)).toHaveLength(1);

    // Diusulkan saat B tidak terpilih, tetapi approval datang dengan pilihan [A, B].
    const allowed = await proposeAndApprove(narrow, wide, b.projectId);
    expect(allowed?.output).toMatchObject({ ok: true });
    const rows = await stagesOf(b.projectId);
    expect(rows).toHaveLength(2);
    expect(rows.every((row) => row.tenantId === b.tenantId)).toBe(true);
    const audits = await auditRowsFor("project_stage", rows[1]?.id ?? "");
    expect(audits).toHaveLength(1);
    expect(audits[0]).toMatchObject({ tenantId: b.tenantId, source: "ai" });
  });

  it("thread dan pesan chat tanpa Tenant: terbuka di pilihan mana pun, hanya untuk pemilik (Req 12.5)", async () => {
    const { a, b } = await buildTwoTenantFixture();
    const both = await createTestActor({
      role: "manager",
      memberships: [{ tenantId: a.tenantId }, { tenantId: b.tenantId }],
    });
    await setAiModel(both);
    const threadId = crypto.randomUUID();
    await runChat(
      await aiCtx(both, [a.tenantId], [a.tenantId, b.tenantId]),
      chatUserTurn(threadId, "halo"),
      scriptedModel([textStep("Halo.")]).model,
    );

    for (const tenantId of [a.tenantId, b.tenantId]) {
      const list = await api("GET", "/chat/threads", scoped(both, tenantId));
      expect(list.status).toBe(200);
      const items = await readJson<{ id: string }[]>(list);
      expect(items.map((t) => t.id)).toContain(threadId);
      const detail = await api(
        "GET",
        `/chat/threads/${threadId}`,
        scoped(both, tenantId),
      );
      expect(detail.status).toBe(200);
    }

    // Anggota Tenant yang sama tetap tidak bisa membukanya.
    const other = await api(
      "GET",
      `/chat/threads/${threadId}`,
      scoped(a.manager, a.tenantId),
    );
    expect([403, 404]).toContain(other.status);
  });
});

describe("Anti bocor: ai/tools/google.ts", () => {
  it("list_events dan search_email dengan person_email staff B ditolak tanpa fetch Google", async () => {
    const { a, b } = await buildTwoTenantFixture();
    await seedGoogleAccount(a.manager.actor.userId);
    const ctx = await aiCtx(a.manager, [a.tenantId]);
    const budget = new TurnBudget();
    const tools = createGoogleTools({
      ctx,
      env,
      team: await loadTeam(ctx),
      budget,
    });
    const spy = vi.spyOn(globalThis, "fetch");
    try {
      const events = await tools.list_events.execute?.(
        {
          person_email: b.staff1.actor.email,
          from: "2026-06-01",
          to: "2026-06-30",
        },
        execOptions,
      );
      const email = await tools.search_email.execute?.(
        {
          query: "POC",
          person_email: b.staff1.actor.email,
          newer_than_days: 90,
          max: 8,
        },
        execOptions,
      );
      for (const result of [events, email]) {
        expect(result).toMatchObject({ ok: false, code: "forbidden" });
        expect(JSON.stringify(result)).toContain(
          "bukan anggota aktif tim yang dipilih",
        );
      }
      expect(spy).not.toHaveBeenCalled();
      expect(budget.googleUsed).toBe(0);
    } finally {
      spy.mockRestore();
    }
  });
});

describe("Anti bocor: tenant-selection-store.ts", () => {
  it("PUT tenant-selection berisi Tenant B dibalas 403 tanpa menyimpan apa pun", async () => {
    const { a, b } = await buildTwoTenantFixture();
    const before = await snapshotSide(b);
    const stored = async (actor: TestActor) =>
      getDb(env)
        .select({ tenantId: schema.personnelTenantSelections.tenantId })
        .from(schema.personnelTenantSelections)
        .where(
          eq(
            schema.personnelTenantSelections.personnelId,
            actor.actor.personnelId,
          ),
        );

    for (const actor of [a.staff1, a.manager, a.tenantAdmin]) {
      for (const ids of [[b.tenantId], [a.tenantId, b.tenantId]]) {
        const response = await api("PUT", "/me/tenant-selection", {
          cookie: actor.cookie,
          body: { tenant_ids: ids },
        });
        expect(response.status).toBe(403);
        expect((await readJson<ErrorBody>(response)).error.code).toBe(
          "forbidden",
        );
        expect(await stored(actor)).toEqual([]);
      }
    }
    expect(await snapshotSide(b)).toEqual(before);

    // Pilihan Tenant A sendiri tersimpan hanya untuk pemanggilnya.
    const ok = await api("PUT", "/me/tenant-selection", {
      cookie: a.manager.cookie,
      body: { tenant_ids: [a.tenantId] },
    });
    expect(ok.status).toBe(200);
    expect(await stored(a.manager)).toEqual([{ tenantId: a.tenantId }]);
    expect(await stored(b.manager)).toEqual([]);
  });
});

describe("Anti bocor: tenants.ts", () => {
  it("actor non Admin_Global dibalas 403 untuk daftar, buat, rename, dan arsip Tenant tanpa mengubah data", async () => {
    const { a, b } = await buildTwoTenantFixture();
    const tenantRows = async () =>
      getDb(env).select().from(schema.tenants).orderBy(schema.tenants.id);
    const auditCount = async () =>
      (await getDb(env).select().from(schema.auditLog)).length;
    const beforeTenants = await tenantRows();
    const beforeAudit = await auditCount();
    const beforeA = await snapshotSide(a);
    const beforeB = await snapshotSide(b);

    for (const actor of [a.staff1, a.manager, a.tenantAdmin, b.manager]) {
      const attempts: Array<[string, string, unknown]> = [
        ["GET", "/tenants", undefined],
        ["POST", "/tenants", { name: "Tim Selundupan" }],
        ["PATCH", `/tenants/${b.tenantId}`, { name: "Diganti Paksa" }],
        ["PATCH", `/tenants/${a.tenantId}`, { name: "Diganti Paksa" }],
        ["POST", `/tenants/${b.tenantId}/archive`, undefined],
        ["POST", `/tenants/${a.tenantId}/archive`, undefined],
        // Task 23: pratinjau dan aktifkan kembali.
        ["GET", `/tenants/${b.tenantId}/reactivation-preview`, undefined],
        ["POST", `/tenants/${b.tenantId}/reactivate`, undefined],
        ["POST", `/tenants/${a.tenantId}/reactivate`, undefined],
        // Task 24: pratinjau dan hapus permanen.
        ["GET", `/tenants/${b.tenantId}/delete-preview`, undefined],
        ["DELETE", `/tenants/${b.tenantId}`, { confirm_name: "Hapus Paksa" }],
        ["DELETE", `/tenants/${a.tenantId}`, { confirm_name: "Hapus Paksa" }],
      ];
      for (const [method, path, body] of attempts) {
        const response = await api(method, path, {
          cookie: actor.cookie,
          body,
        });
        expect(response.status, `${method} ${path}`).toBe(403);
        expect((await readJson<ErrorBody>(response)).error.code).toBe(
          "forbidden",
        );
      }
    }

    expect(await tenantRows()).toEqual(beforeTenants);
    expect(await auditCount()).toBe(beforeAudit);
    expect(await snapshotSide(a)).toEqual(beforeA);
    expect(await snapshotSide(b)).toEqual(beforeB);
  });
});

describe("Anti bocor: tenant-members.ts", () => {
  it("actor non Admin_Global dibalas 403 untuk daftar, tambah, dan ubah keanggotaan tanpa mengubah data", async () => {
    const { a, b } = await buildTwoTenantFixture();
    const outsider = await createTestActor({
      role: "manager",
      memberships: [],
    });
    const auditCount = async () =>
      (await getDb(env).select().from(schema.auditLog)).length;
    const beforeAudit = await auditCount();
    const beforeA = await snapshotSide(a);
    const beforeB = await snapshotSide(b);

    for (const actor of [a.staff1, a.manager, a.tenantAdmin, b.manager]) {
      const attempts: Array<[string, string, unknown]> = [];
      for (const tenantId of [a.tenantId, b.tenantId]) {
        attempts.push(
          ["GET", `/tenants/${tenantId}/members`, undefined],
          [
            "POST",
            `/tenants/${tenantId}/members`,
            { personnel_id: outsider.actor.personnelId },
          ],
          [
            "PATCH",
            `/tenants/${tenantId}/members/${a.staff2.actor.personnelId}`,
            { active: false },
          ],
          [
            "PATCH",
            `/tenants/${tenantId}/members/${b.staff2.actor.personnelId}`,
            { is_tenant_admin: true },
          ],
        );
      }
      for (const [method, path, body] of attempts) {
        const response = await api(method, path, {
          cookie: actor.cookie,
          body,
        });
        expect(response.status, `${method} ${path}`).toBe(403);
        expect((await readJson<ErrorBody>(response)).error.code).toBe(
          "forbidden",
        );
      }
    }

    expect(await auditCount()).toBe(beforeAudit);
    expect(await snapshotSide(a)).toEqual(beforeA);
    expect(await snapshotSide(b)).toEqual(beforeB);
  });
});
