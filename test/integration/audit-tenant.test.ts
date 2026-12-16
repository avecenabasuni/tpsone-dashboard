// Tenant audit per entitas (Req 13.1, 13.2, design.md multi-tenant tabel
// "Audit dan recent_changes"). Data_Per_Tenant ditulis di Tenant B (bukan
// Tenant_Pertama), supaya terbukti `tenant_id` audit mengikuti Tenant data,
// bukan nilai tetap `tnt_tps1`.
import { env } from "cloudflare:workers";
import { eq } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import { FIRST_TENANT_ID, TENANT_HEADER } from "../../shared/tenant";
import type {
  ActivityView,
  CertificationView,
  FindOrCreateResult,
  PersonnelView,
  ProductView,
  ProjectView,
  SalesPersonView,
} from "../../shared/types";
import { getDb, schema } from "../../worker/db/client";
import { api, readJson } from "../helpers/api";
import { createTestActor, type TestActor } from "../helpers/create-test-actor";
import { jakartaOffset } from "../helpers/project-fixtures";
import {
  allAuditRows,
  auditRowsFor,
  insertProduct,
} from "../helpers/seed-data";
import {
  buildTwoTenantFixture,
  type TenantSide,
} from "../helpers/tenant-fixtures";
import { AUTH_WARMUP_TIMEOUT_MS, warmUpAuth } from "../helpers/warm-up-auth";

beforeAll(warmUpAuth, AUTH_WARMUP_TIMEOUT_MS);

function inTenant(actor: TestActor, tenantId: string) {
  return { cookie: actor.cookie, headers: { [TENANT_HEADER]: tenantId } };
}

/** Semua audit entitas itu memakai satu `tenant_id` yang diharapkan. */
async function expectAuditTenant(
  entity: string,
  entityId: string,
  tenantId: string | null,
): Promise<void> {
  const rows = await auditRowsFor(entity, entityId);
  expect(rows.length, `${entity} ${entityId}`).toBeGreaterThan(0);
  for (const row of rows) {
    expect(row.tenantId, `${entity} ${row.action}`).toBe(tenantId);
  }
}

async function salesIdFor(actor: TestActor, tenantId: string) {
  const response = await api("POST", "/sales-people", {
    ...inTenant(actor, tenantId),
    body: {
      name: `Sales Audit ${crypto.randomUUID()}`,
      division_id: "div_eri",
    },
  });
  const result = await readJson<FindOrCreateResult<SalesPersonView>>(response);
  return result.item.id;
}

/** Tenant B; staff1 dan staff2 dijadikan bawahan langsung manager Tenant B. */
async function tenantB(): Promise<TenantSide> {
  const { b } = await buildTwoTenantFixture();
  const db = getDb(env);
  for (const staff of [b.staff1, b.staff2]) {
    await db
      .update(schema.personnel)
      .set({ supervisorId: b.manager.actor.personnelId })
      .where(eq(schema.personnel.id, staff.actor.personnelId));
  }
  return b;
}

describe("Tenant audit per entitas", () => {
  it("project, project_stage, activity, dan product memakai Tenant data", async () => {
    const b = await tenantB();
    const opts = inTenant(b.manager, b.tenantId);

    const productRes = await api("POST", "/products", {
      ...opts,
      body: { name: `Produk Audit ${crypto.randomUUID().slice(0, 8)}` },
    });
    expect(productRes.status).toBe(201);
    const product = await readJson<ProductView>(productRes);
    await api("PATCH", `/products/${product.id}`, {
      ...opts,
      body: { color: "#123456" },
    });
    await expectAuditTenant("product", product.id, b.tenantId);

    const projectRes = await api("POST", "/projects", {
      ...opts,
      body: {
        customer_id: b.customerId,
        sales_person_id: await salesIdFor(b.manager, b.tenantId),
        owner_id: b.staff1.actor.personnelId,
        product_ids: [b.productId],
      },
    });
    expect(projectRes.status).toBe(201);
    const project = await readJson<ProjectView>(projectRes);
    await api("PATCH", `/projects/${project.id}`, {
      ...opts,
      body: { notes: "Diubah untuk audit." },
    });
    await expectAuditTenant("project", project.id, b.tenantId);
    expect(
      (await auditRowsFor("project", project.id)).map((r) => r.action),
    ).toEqual(["create", "update"]);

    const stageRes = await api("POST", `/projects/${project.id}/stages`, {
      ...opts,
      body: { stage: "presentation", date: jakartaOffset(-1) },
    });
    expect(stageRes.status).toBe(201);
    await expectStageAudits(project.id, b.tenantId);

    const activityRes = await api("POST", "/activities", {
      ...opts,
      body: {
        personnel_id: b.staff1.actor.personnelId,
        type_id: "meeting",
        date: jakartaOffset(-1),
        summary: "Audit per Tenant",
      },
    });
    expect(activityRes.status).toBe(201);
    const activity = await readJson<ActivityView>(activityRes);
    await api("DELETE", `/activities/${activity.id}`, opts);
    await expectAuditTenant("activity", activity.id, b.tenantId);
  });

  it("perubahan penugasan produk (personnel) memakai Tenant produk", async () => {
    const b = await tenantB();
    const other = await insertProduct({ tenantId: b.tenantId });
    const response = await api(
      "PUT",
      `/personnel/${b.staff2.actor.personnelId}/products`,
      {
        ...inTenant(b.manager, b.tenantId),
        body: { product_ids: [b.productId, other] },
      },
    );
    expect(response.status).toBe(200);
    const rows = await auditRowsFor("personnel", b.staff2.actor.personnelId);
    expect(rows.at(-1)?.tenantId).toBe(b.tenantId);
  });

  it("keanggotaan memakai Tenant keanggotaan; profil personnel tanpa Tenant", async () => {
    const admin = await createTestActor({ role: "manager", isAdmin: true });
    const product = await insertProduct();
    const created = await api("POST", "/personnel", {
      cookie: admin.cookie,
      body: {
        email: `audit.${crypto.randomUUID().slice(0, 8)}@berca.co.id`,
        full_name: "Audit Tenant",
        short_name: "Audit",
        role: "staff",
        is_admin: false,
        tenant_id: FIRST_TENANT_ID,
        product_ids: [product],
      },
    });
    expect(created.status).toBe(201);
    const person = await readJson<PersonnelView>(created);
    await api("PATCH", `/personnel/${person.id}`, {
      cookie: admin.cookie,
      body: { short_name: "Audit2" },
    });
    await api("PATCH", `/personnel/${person.id}`, {
      cookie: admin.cookie,
      body: { active: false },
    });

    await expectAuditTenant("tenant_member", person.id, FIRST_TENANT_ID);
    const personnelRows = await auditRowsFor("personnel", person.id);
    expect(personnelRows.length).toBeGreaterThanOrEqual(3);
    for (const row of personnelRows) expect(row.tenantId).toBeNull();
  });

  it("customer, sales, divisi, tipe aktivitas, setting, saran, dan sertifikasi tanpa Tenant", async () => {
    const b = await tenantB();
    const admin = await createTestActor({ role: "manager", isAdmin: true });
    const opts = { cookie: admin.cookie };
    const suffix = crypto.randomUUID().slice(0, 8);

    const customer = await readJson<FindOrCreateResult<{ id: string }>>(
      await api("POST", "/customers", {
        ...opts,
        body: { name: `Customer Audit ${suffix}` },
      }),
    );
    await expectAuditTenant("customer", customer.item.id, null);

    const sales = await salesIdFor(admin, FIRST_TENANT_ID);
    await expectAuditTenant("sales_person", sales, null);

    const division = await api("POST", "/divisions", {
      ...opts,
      body: {
        code: `A${suffix.slice(0, 3).toUpperCase()}`,
        name: `Divisi ${suffix}`,
      },
    });
    expect(division.status).toBe(201);
    const divisionView = await readJson<{ id: string }>(division);
    await expectAuditTenant("division", divisionView.id, null);

    const type = await api("POST", "/activity-types", {
      ...opts,
      body: { name: `Tipe Audit ${suffix}` },
    });
    expect([200, 201]).toContain(type.status);
    const typeView = await readJson<FindOrCreateResult<{ id: string }>>(type);
    await expectAuditTenant("activity_type", typeView.item.id, null);

    const settings = await api("PATCH", "/settings", {
      ...opts,
      body: { stale_days: 21 },
    });
    expect(settings.status).toBe(200);
    await expectAuditTenant("app_settings", "stale_days", null);

    const suggestion = await api("POST", "/suggestions", {
      ...opts,
      body: { title: `Saran ${suffix}`, body: "Isi saran audit." },
    });
    expect(suggestion.status).toBe(201);
    const suggestionView = await readJson<{ id: string }>(suggestion);
    await expectAuditTenant("suggestion", suggestionView.id, null);

    const staff = b.staff1;
    const cert = await api("POST", "/certifications", {
      ...inTenant(staff, b.tenantId),
      body: {
        issuer: "PearsonVue",
        name: `Sertifikasi Audit ${suffix}`,
        kind: "certification",
        status: "planned",
        date: jakartaOffset(0),
      },
    });
    expect(cert.status).toBe(201);
    const certView = await readJson<CertificationView>(cert);
    await expectAuditTenant("certification", certView.id, null);
  });
});

/** Audit stage project itu (entity_id = id stage) memakai Tenant project. */
async function expectStageAudits(projectId: string, tenantId: string) {
  const rows = (await allAuditRows()).filter(
    (row) =>
      row.entity === "project_stage" && row.changesJson.includes(projectId),
  );
  expect(rows.length).toBeGreaterThan(0);
  for (const row of rows) expect(row.tenantId).toBe(tenantId);
}
