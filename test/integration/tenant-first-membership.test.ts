// Keanggotaan TPS 1 otomatis di Tahap_1 (Req 19.8, MT-15): tambah dan aktifkan
// kembali personnel membuat keanggotaan aktif Tenant_Pertama di batch yang
// sama, resign menonaktifkannya tanpa melepas produk.
import { env } from "cloudflare:workers";
import { and, eq } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import { FIRST_TENANT_ID } from "../../shared/tenant";
import type { PersonnelView } from "../../shared/types";
import { getDb, schema } from "../../worker/db/client";
import { createPersonnel } from "../../worker/services/personnel";
import { api, readJson } from "../helpers/api";
import {
  createTestActor,
  loginAsPersonnel,
} from "../helpers/create-test-actor";
import {
  allAuditRows,
  assignProducts,
  insertProduct,
  personnelProductIds,
} from "../helpers/seed-data";
import { createServiceCtxForTest } from "../helpers/service-ctx";
import { AUTH_WARMUP_TIMEOUT_MS, warmUpAuth } from "../helpers/warm-up-auth";

beforeAll(warmUpAuth, AUTH_WARMUP_TIMEOUT_MS);

async function membershipsOf(personnelId: string) {
  return getDb(env)
    .select()
    .from(schema.tenantMembers)
    .where(eq(schema.tenantMembers.personnelId, personnelId));
}

async function memberAudits(personnelId: string) {
  return getDb(env)
    .select()
    .from(schema.auditLog)
    .where(
      and(
        eq(schema.auditLog.entity, "tenant_member"),
        eq(schema.auditLog.entityId, personnelId),
      ),
    );
}

function newStaffBody(productId: string, prefix: string) {
  return {
    email: `${prefix}@berca.co.id`,
    full_name: `Staff ${prefix}`,
    short_name: prefix,
    title: "TPS",
    role: "staff",
    is_admin: false,
    product_ids: [productId],
  };
}

describe("keanggotaan TPS 1 di Tahap_1", () => {
  it("POST /api/personnel membuat keanggotaan aktif TPS 1 dan personnel baru bisa membuka rute data", async () => {
    const admin = await createTestActor({ role: "staff", isAdmin: true });
    const product = await insertProduct();

    const response = await api("POST", "/personnel", {
      cookie: admin.cookie,
      body: newStaffBody(product, "baru.tahap1"),
    });
    expect(response.status).toBe(201);
    const created = await readJson<PersonnelView>(response);

    const rows = await membershipsOf(created.id);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      tenantId: FIRST_TENANT_ID,
      active: true,
      isTenantAdmin: false,
    });

    const audits = await memberAudits(created.id);
    expect(audits).toHaveLength(1);
    expect(audits[0]).toMatchObject({
      tenantId: FIRST_TENANT_ID,
      action: "create",
      actorPersonnelId: admin.actor.personnelId,
    });

    // Penugasan produk tercatat di Tenant_Pertama.
    const links = await getDb(env)
      .select()
      .from(schema.personnelProducts)
      .where(eq(schema.personnelProducts.personnelId, created.id));
    expect(links.map((l) => l.tenantId)).toEqual([FIRST_TENANT_ID]);

    // Personnel baru itu bisa login dan membuka rute data tanpa 403.
    const session = await loginAsPersonnel(created.id);
    expect(
      (await api("GET", "/projects", { cookie: session.cookie })).status,
    ).toBe(200);
  });

  it("personnel tanpa keanggotaan yang diaktifkan kembali mendapat keanggotaan TPS 1", async () => {
    const person = await createTestActor({ role: "staff", memberships: [] });
    const admin = await createTestActor({ role: "staff", isAdmin: true });
    // Tanpa keanggotaan: 403.
    expect(
      (await api("GET", "/projects", { cookie: person.cookie })).status,
    ).toBe(403);

    // Resign lalu aktifkan kembali lewat API membuat keanggotaan TPS 1.
    const product = await insertProduct();
    await assignProducts(person.actor.personnelId, [product]);
    const resign = await api(
      "PATCH",
      `/personnel/${person.actor.personnelId}`,
      {
        cookie: admin.cookie,
        body: { active: false },
      },
    );
    expect(resign.status).toBe(200);
    const reactivate = await api(
      "PATCH",
      `/personnel/${person.actor.personnelId}`,
      { cookie: admin.cookie, body: { active: true } },
    );
    expect(reactivate.status).toBe(200);
    expect(
      (await api("GET", "/projects", { cookie: person.cookie })).status,
    ).toBe(200);
  });

  it("batch yang gagal tidak meninggalkan personnel maupun keanggotaan", async () => {
    const product = await insertProduct();
    // Actor fiktif: audit personnel melanggar FK `actor_personnel_id`, sehingga
    // seluruh batch dibatalkan setelah semua pengecekan awal lolos.
    const ctx = createServiceCtxForTest({
      personnelId: "psn_tidak_ada",
      userId: "usr_tidak_ada",
      email: "fiktif@berca.co.id",
      fullName: "Fiktif",
      shortName: "Fiktif",
      role: "manager",
      isAdmin: true,
    });
    const auditBefore = (await allAuditRows()).length;

    await expect(
      createPersonnel(ctx, {
        email: "gagal.batch@berca.co.id",
        full_name: "Gagal Batch",
        short_name: "Gagal",
        title: null,
        role: "staff",
        is_admin: false,
        product_ids: [product],
      }),
    ).rejects.toThrow(/FOREIGN KEY/i);

    const db = getDb(env);
    const people = await db
      .select()
      .from(schema.personnel)
      .where(eq(schema.personnel.email, "gagal.batch@berca.co.id"));
    expect(people).toEqual([]);
    const members = await db.select().from(schema.tenantMembers);
    const personnelCount = await db.select().from(schema.personnel);
    expect(members.length).toBe(personnelCount.length);
    expect((await allAuditRows()).length).toBe(auditBefore);
  });

  it("produk tidak valid ditolak tanpa personnel maupun keanggotaan", async () => {
    const admin = await createTestActor({ role: "staff", isAdmin: true });
    const inactive = await insertProduct({ active: false });
    const db = getDb(env);
    const membersBefore = (await db.select().from(schema.tenantMembers)).length;

    const response = await api("POST", "/personnel", {
      cookie: admin.cookie,
      body: newStaffBody(inactive, "produk.salah"),
    });
    expect(response.status).toBe(400);
    const people = await db
      .select()
      .from(schema.personnel)
      .where(eq(schema.personnel.email, "produk.salah@berca.co.id"));
    expect(people).toEqual([]);
    expect((await db.select().from(schema.tenantMembers)).length).toBe(
      membersBefore,
    );
  });

  it("resign menonaktifkan keanggotaan, session lama 401, produk tetap dipegang", async () => {
    const admin = await createTestActor({ role: "staff", isAdmin: true });
    const staff = await createTestActor({ role: "staff" });
    const product = await insertProduct();
    await assignProducts(staff.actor.personnelId, [product]);
    const [before] = await membershipsOf(staff.actor.personnelId);

    const response = await api(
      "PATCH",
      `/personnel/${staff.actor.personnelId}`,
      { cookie: admin.cookie, body: { active: false } },
    );
    expect(response.status).toBe(200);

    const [after] = await membershipsOf(staff.actor.personnelId);
    expect(after).toMatchObject({
      tenantId: FIRST_TENANT_ID,
      active: false,
      isTenantAdmin: false,
    });
    expect(after?.updatedAt).toBeGreaterThan(before?.updatedAt ?? 0);
    const audits = await memberAudits(staff.actor.personnelId);
    expect(audits).toHaveLength(1);
    expect(audits[0]).toMatchObject({
      tenantId: FIRST_TENANT_ID,
      action: "update",
    });

    expect((await api("GET", "/me", { cookie: staff.cookie })).status).toBe(
      401,
    );
    expect(await personnelProductIds(staff.actor.personnelId)).toEqual([
      product,
    ]);
  });

  it("aktifkan kembali personnel mengaktifkan keanggotaan TPS 1", async () => {
    const admin = await createTestActor({ role: "staff", isAdmin: true });
    const staff = await createTestActor({ role: "staff" });
    const product = await insertProduct();
    await assignProducts(staff.actor.personnelId, [product]);

    for (const active of [false, true]) {
      const response = await api(
        "PATCH",
        `/personnel/${staff.actor.personnelId}`,
        { cookie: admin.cookie, body: { active } },
      );
      expect(response.status).toBe(200);
    }

    const rows = await membershipsOf(staff.actor.personnelId);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ tenantId: FIRST_TENANT_ID, active: true });
    const audits = await memberAudits(staff.actor.personnelId);
    expect(audits.map((a) => a.action)).toEqual(["update", "update"]);
    expect((await api("GET", "/me", { cookie: staff.cookie })).status).toBe(
      200,
    );
    expect(
      (await api("GET", "/projects", { cookie: staff.cookie })).status,
    ).toBe(200);
  });

  it("resign admin terakhir ditolak tanpa mengubah keanggotaan", async () => {
    // Seed admin `psn_rizki_soeharto` dinonaktifkan dulu supaya actor admin ini
    // satu-satunya admin aktif.
    const admin = await createTestActor({ role: "staff", isAdmin: true });
    const seedAdmin = await api("PATCH", "/personnel/psn_rizki_soeharto", {
      cookie: admin.cookie,
      body: { active: false },
    });
    expect(seedAdmin.status).toBe(200);
    const before = await membershipsOf(admin.actor.personnelId);
    const auditBefore = (await allAuditRows()).length;

    const response = await api(
      "PATCH",
      `/personnel/${admin.actor.personnelId}`,
      { cookie: admin.cookie, body: { active: false } },
    );
    expect(response.status).toBe(409);
    expect(await membershipsOf(admin.actor.personnelId)).toEqual(before);
    expect((await allAuditRows()).length).toBe(auditBefore);
  });
});
