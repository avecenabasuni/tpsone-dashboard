// Keanggotaan dan siklus hidup personnel per Tenant (multi-tenant task 22):
// tambah dan aktifkan kembali keanggotaan, Admin_Tenant, nonaktifkan, pindah
// tim dua langkah, resign, dan ubah role menjadi staff.
import { env } from "cloudflare:workers";
import { and, eq } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import { TENANT_HEADER } from "../../shared/tenant";
import type {
  ActivityListResponse,
  PersonnelView,
  TenantMemberView,
} from "../../shared/types";
import { getDb, schema } from "../../worker/db/client";
import { api, type ErrorBody, readJson } from "../helpers/api";
import { createTestActor, type TestActor } from "../helpers/create-test-actor";
import {
  assignProducts,
  auditRowsFor,
  insertProduct,
} from "../helpers/seed-data";
import {
  buildTenantSide,
  insertTenant,
  snapshotSide,
  type TenantSide,
} from "../helpers/tenant-fixtures";
import { AUTH_WARMUP_TIMEOUT_MS, warmUpAuth } from "../helpers/warm-up-auth";

beforeAll(warmUpAuth, AUTH_WARMUP_TIMEOUT_MS);

const STAFF_MESSAGE = "Staff wajib memegang minimal 1 produk.";

async function adminActor(): Promise<TestActor> {
  return createTestActor({ role: "manager", isAdmin: true });
}

/** Jadikan `supervisorId` atasan langsung `personnelId` (hierarki RBAC). */
async function linkSupervisor(
  personnelId: string,
  supervisorId: string,
): Promise<void> {
  await getDb(env)
    .update(schema.personnel)
    .set({ supervisorId })
    .where(eq(schema.personnel.id, personnelId));
}

async function newTenantSide(): Promise<TenantSide> {
  return buildTenantSide(await insertTenant());
}

async function membership(tenantId: string, personnelId: string) {
  const [row] = await getDb(env)
    .select()
    .from(schema.tenantMembers)
    .where(
      and(
        eq(schema.tenantMembers.tenantId, tenantId),
        eq(schema.tenantMembers.personnelId, personnelId),
      ),
    );
  return row;
}

async function assignmentRows(personnelId: string) {
  return getDb(env)
    .select()
    .from(schema.personnelProducts)
    .where(eq(schema.personnelProducts.personnelId, personnelId));
}

function addMember(
  admin: TestActor,
  tenantId: string,
  body: Record<string, unknown>,
) {
  return api("POST", `/tenants/${tenantId}/members`, {
    cookie: admin.cookie,
    body,
  });
}

function patchMember(
  admin: TestActor,
  tenantId: string,
  personnelId: string,
  body: Record<string, unknown>,
) {
  return api("PATCH", `/tenants/${tenantId}/members/${personnelId}`, {
    cookie: admin.cookie,
    body,
  });
}

/** Data bisnis sisi itu, tanpa keanggotaan dan penugasan yang memang berubah. */
async function businessRows(side: TenantSide) {
  const {
    membershipRows: _m,
    assignmentRows: _a,
    ...rest
  } = await snapshotSide(side);
  return rest;
}

describe("tambah keanggotaan (Req 2.1, 2.2, 2.3, 2.5, 16.5)", () => {
  it("manager boleh aktif di 2 Tenant, dengan audit di Tenant itu", async () => {
    const admin = await adminActor();
    const b = await newTenantSide();
    const manager = await createTestActor({ role: "manager" });

    const response = await addMember(admin, b.tenantId, {
      personnel_id: manager.actor.personnelId,
    });

    expect(response.status).toBe(201);
    const view = await readJson<TenantMemberView>(response);
    expect(view).toMatchObject({
      personnel: { id: manager.actor.personnelId, role: "manager" },
      active: true,
      is_tenant_admin: false,
      product_ids: [],
    });
    const scope = await readJson<{ tenants: { access: { id: string }[] } }>(
      await api("GET", "/me", { cookie: manager.cookie }),
    );
    expect(scope.tenants.access.map((t) => t.id)).toContain(b.tenantId);
    expect(scope.tenants.access).toHaveLength(2);
    const audit = (
      await auditRowsFor("tenant_member", manager.actor.personnelId)
    ).filter((row) => row.tenantId === b.tenantId);
    expect(audit).toHaveLength(1);
    expect(audit[0]?.action).toBe("create");
  });

  it("staff yang aktif di Tenant aktif lain ditolak 409 dengan nama Tenant lama, tanpa tulisan", async () => {
    const admin = await adminActor();
    const a = await newTenantSide();
    const b = await newTenantSide();
    const [tenantA] = await getDb(env)
      .select()
      .from(schema.tenants)
      .where(eq(schema.tenants.id, a.tenantId));
    const auditBefore = await auditRowsFor(
      "tenant_member",
      a.staff2.actor.personnelId,
    );

    const response = await addMember(admin, b.tenantId, {
      personnel_id: a.staff2.actor.personnelId,
      product_ids: [b.productId],
    });

    expect(response.status).toBe(409);
    expect((await readJson<ErrorBody>(response)).error.message).toContain(
      tenantA?.name ?? "?",
    );
    expect(await membership(b.tenantId, a.staff2.actor.personnelId)).toBe(
      undefined,
    );
    expect(
      (await assignmentRows(a.staff2.actor.personnelId)).map((r) => r.tenantId),
    ).toEqual([a.tenantId]);
    expect(
      await auditRowsFor("tenant_member", a.staff2.actor.personnelId),
    ).toEqual(auditBefore);
  });

  it("keanggotaan aktif di Tenant diarsip diabaikan untuk aturan staff satu Tenant", async () => {
    const admin = await adminActor();
    const archived = await insertTenant({ status: "archived" });
    const b = await newTenantSide();
    const staff = await createTestActor({
      role: "staff",
      memberships: [{ tenantId: archived }],
    });

    const response = await addMember(admin, b.tenantId, {
      personnel_id: staff.actor.personnelId,
      product_ids: [b.productId],
    });

    expect(response.status).toBe(201);
    expect((await membership(archived, staff.actor.personnelId))?.active).toBe(
      true,
    );
  });

  it("staff tanpa produk ditolak 400, produk Tenant lain ditolak 400, dan produk yang sah tersimpan dalam satu batch", async () => {
    const admin = await adminActor();
    const a = await newTenantSide();
    const b = await newTenantSide();
    const staff = await createTestActor({ role: "staff", memberships: [] });

    const noProducts = await addMember(admin, b.tenantId, {
      personnel_id: staff.actor.personnelId,
    });
    expect(noProducts.status).toBe(400);
    expect(
      (await readJson<ErrorBody>(noProducts)).error.fields?.product_ids,
    ).toBe(STAFF_MESSAGE);

    const otherTenant = await addMember(admin, b.tenantId, {
      personnel_id: staff.actor.personnelId,
      product_ids: [a.productId],
    });
    expect(otherTenant.status).toBe(400);
    expect(
      (await readJson<ErrorBody>(otherTenant)).error.fields,
    ).toHaveProperty("product_ids");
    expect(await membership(b.tenantId, staff.actor.personnelId)).toBe(
      undefined,
    );

    const ok = await addMember(admin, b.tenantId, {
      personnel_id: staff.actor.personnelId,
      product_ids: [b.productId],
    });
    expect(ok.status).toBe(201);
    expect((await readJson<TenantMemberView>(ok)).product_ids).toEqual([
      b.productId,
    ]);
    const rows = await assignmentRows(staff.actor.personnelId);
    expect(rows.map((r) => [r.productId, r.tenantId])).toEqual([
      [b.productId, b.tenantId],
    ]);
  });

  it("Tenant diarsip dibalas 409, personnel nonaktif 400, dan Anggota aktif 409", async () => {
    const admin = await adminActor();
    const archived = await insertTenant({ status: "archived" });
    const b = await newTenantSide();
    const manager = await createTestActor({ role: "manager", memberships: [] });
    const gone = await createTestActor({
      role: "manager",
      active: false,
      memberships: [],
    });

    const toArchived = await addMember(admin, archived, {
      personnel_id: manager.actor.personnelId,
    });
    expect(toArchived.status).toBe(409);
    expect((await readJson<ErrorBody>(toArchived)).error.message).toBe(
      "Tim ini diarsip.",
    );

    const inactive = await addMember(admin, b.tenantId, {
      personnel_id: gone.actor.personnelId,
    });
    expect(inactive.status).toBe(400);
    expect((await readJson<ErrorBody>(inactive)).error.fields).toHaveProperty(
      "personnel_id",
    );

    const twice = await addMember(admin, b.tenantId, {
      personnel_id: b.manager.actor.personnelId,
    });
    expect(twice.status).toBe(409);
  });
});

describe("Admin_Tenant (Req 2.6)", () => {
  it("beri dan cabut peran tercatat di audit; keanggotaan nonaktif 409", async () => {
    const admin = await adminActor();
    const b = await newTenantSide();
    const target = b.staff2.actor.personnelId;

    const grant = await patchMember(admin, b.tenantId, target, {
      is_tenant_admin: true,
    });
    expect(grant.status).toBe(200);
    expect((await readJson<TenantMemberView>(grant)).is_tenant_admin).toBe(
      true,
    );
    const revoke = await patchMember(admin, b.tenantId, target, {
      is_tenant_admin: false,
    });
    expect(revoke.status).toBe(200);
    expect((await membership(b.tenantId, target))?.isTenantAdmin).toBe(false);

    const changes = (await auditRowsFor("tenant_member", target))
      .filter((row) => row.tenantId === b.tenantId)
      .map((row) => JSON.parse(row.changesJson));
    expect(changes).toEqual([
      expect.objectContaining({
        before: { is_tenant_admin: false },
        after: { is_tenant_admin: true },
      }),
      expect.objectContaining({
        before: { is_tenant_admin: true },
        after: { is_tenant_admin: false },
      }),
    ]);

    const off = await patchMember(admin, b.tenantId, target, { active: false });
    expect(off.status).toBe(200);
    const onInactive = await patchMember(admin, b.tenantId, target, {
      is_tenant_admin: true,
    });
    expect(onInactive.status).toBe(409);
  });
});

describe("nonaktifkan keanggotaan (Req 2.7, 2.8, 2.9, 15.2)", () => {
  it("staff dengan project open ditolak 409 berisi jumlahnya, tanpa tulisan", async () => {
    const admin = await adminActor();
    const b = await newTenantSide();
    const owner = b.staff1.actor.personnelId;
    const before = await snapshotSide(b);

    const response = await patchMember(admin, b.tenantId, owner, {
      active: false,
    });

    expect(response.status).toBe(409);
    expect((await readJson<ErrorBody>(response)).error.message).toBe(
      "Masih ada 1 project open. Alihkan dulu lewat ganti pemilik.",
    );
    expect(await snapshotSide(b)).toEqual(before);
  });

  it("melepas produk, mencabut Admin_Tenant, mencatat released_product_ids, dan nama tetap tampil di data lama dan filter", async () => {
    const admin = await adminActor();
    const b = await newTenantSide();
    const target = b.tenantAdmin.actor.personnelId;
    await linkSupervisor(target, b.manager.actor.personnelId);
    const db = getDb(env);
    const activityId = `act_tm_${crypto.randomUUID().slice(0, 8)}`;
    await db.insert(schema.activities).values({
      id: activityId,
      personnelId: target,
      typeId: "meeting",
      date: "2026-05-06",
      summary: "Aktivitas Admin_Tenant",
      source: "manual",
      createdBy: target,
      createdAt: Date.now(),
      updatedAt: Date.now(),
      tenantId: b.tenantId,
    });
    const businessBefore = await businessRows(b);

    const response = await patchMember(admin, b.tenantId, target, {
      active: false,
    });

    expect(response.status).toBe(200);
    expect(await readJson<TenantMemberView>(response)).toMatchObject({
      active: false,
      is_tenant_admin: false,
      product_ids: [],
    });
    expect(await assignmentRows(target)).toEqual([]);
    const [audit] = (await auditRowsFor("tenant_member", target)).filter(
      (row) => row.tenantId === b.tenantId,
    );
    expect(JSON.parse(audit?.changesJson ?? "{}")).toMatchObject({
      before: { active: true, is_tenant_admin: true },
      after: { active: false, is_tenant_admin: false },
      released_product_ids: [b.productId],
    });
    expect(await businessRows(b)).toEqual(businessBefore);

    const opts = {
      cookie: b.manager.cookie,
      headers: { [TENANT_HEADER]: b.tenantId },
    };
    const list = await readJson<ActivityListResponse>(
      await api("GET", `/activities?tps=${target}`, opts),
    );
    expect(list.items.map((item) => item.personnel.id)).toEqual([target]);
    expect(list.items[0]?.personnel.short_name).toBe(
      b.tenantAdmin.actor.shortName,
    );
    const people = await readJson<PersonnelView[]>(
      await api("GET", "/personnel?include_inactive=1", {
        cookie: admin.cookie,
        headers: { [TENANT_HEADER]: b.tenantId },
      }),
    );
    const listed = people.find((p) => p.id === target);
    expect(listed?.memberships).toEqual([
      expect.objectContaining({ active: false, is_tenant_admin: false }),
    ]);
  });

  it("aktifkan kembali staff tanpa product_ids ditolak 400, dengan produk diterima", async () => {
    const admin = await adminActor();
    const b = await newTenantSide();
    const target = b.staff2.actor.personnelId;
    await patchMember(admin, b.tenantId, target, { active: false });

    const rejected = await patchMember(admin, b.tenantId, target, {
      active: true,
    });
    expect(rejected.status).toBe(400);
    expect(
      (await readJson<ErrorBody>(rejected)).error.fields?.product_ids,
    ).toBe(STAFF_MESSAGE);
    expect((await membership(b.tenantId, target))?.active).toBe(false);

    const accepted = await patchMember(admin, b.tenantId, target, {
      active: true,
      product_ids: [b.productId],
    });
    expect(accepted.status).toBe(200);
    expect(await readJson<TenantMemberView>(accepted)).toMatchObject({
      active: true,
      product_ids: [b.productId],
    });
  });

  it("product_ids pada keanggotaan aktif ditolak 400", async () => {
    const admin = await adminActor();
    const b = await newTenantSide();

    const response = await patchMember(
      admin,
      b.tenantId,
      b.staff2.actor.personnelId,
      { product_ids: [b.productId] },
    );

    expect(response.status).toBe(400);
    expect((await readJson<ErrorBody>(response)).error.fields).toHaveProperty(
      "product_ids",
    );
  });
});

describe("pindah tim dua langkah (Req 15.1, 15.3)", () => {
  it("nonaktifkan di Tenant lama lalu tambah di Tenant baru, data lama tetap di Tenant lama", async () => {
    const admin = await adminActor();
    const a = await newTenantSide();
    const b = await newTenantSide();
    const mover = a.staff2.actor.personnelId;
    const businessA = await businessRows(a);

    const step1 = await patchMember(admin, a.tenantId, mover, {
      active: false,
    });
    expect(step1.status).toBe(200);
    const step2 = await addMember(admin, b.tenantId, {
      personnel_id: mover,
      product_ids: [b.productId],
    });
    expect(step2.status).toBe(201);

    const oldMembership = await membership(a.tenantId, mover);
    const newMembership = await membership(b.tenantId, mover);
    expect(oldMembership?.active).toBe(false);
    expect(newMembership?.active).toBe(true);
    expect(newMembership?.updatedAt ?? 0).toBeGreaterThan(
      oldMembership?.updatedAt ?? 0,
    );
    expect((await assignmentRows(mover)).map((r) => r.tenantId)).toEqual([
      b.tenantId,
    ]);
    expect(await businessRows(a)).toEqual(businessA);
  });
});

describe("resign dan ubah role (Req 2.4, 15.4, 15.5)", () => {
  it("resign menonaktifkan semua keanggotaan, mencabut Admin_Tenant, dan melepas semua produk", async () => {
    const admin = await adminActor();
    const a = await newTenantSide();
    const b = await newTenantSide();
    const manager = await createTestActor({
      role: "manager",
      memberships: [
        { tenantId: a.tenantId, isTenantAdmin: true },
        { tenantId: b.tenantId },
      ],
    });
    const managerId = manager.actor.personnelId;
    await assignProducts(managerId, [a.productId], a.tenantId);
    await assignProducts(managerId, [b.productId], b.tenantId);

    const response = await api("PATCH", `/personnel/${managerId}`, {
      cookie: admin.cookie,
      body: { active: false },
    });

    expect(response.status).toBe(200);
    for (const tenantId of [a.tenantId, b.tenantId]) {
      expect(await membership(tenantId, managerId)).toMatchObject({
        active: false,
        isTenantAdmin: false,
      });
    }
    expect(await assignmentRows(managerId)).toEqual([]);
    const audits = await auditRowsFor("tenant_member", managerId);
    expect(audits.map((row) => row.tenantId).sort()).toEqual(
      [a.tenantId, b.tenantId].sort(),
    );
    const released = Object.fromEntries(
      audits.map((row) => [
        row.tenantId,
        JSON.parse(row.changesJson).released_product_ids,
      ]),
    );
    expect(released).toEqual({
      [a.tenantId]: [a.productId],
      [b.tenantId]: [b.productId],
    });
  });

  it("resign pemilik project open tidak diblokir, dan nama tetap tampil di project lama", async () => {
    const admin = await adminActor();
    const b = await newTenantSide();
    const owner = b.staff1.actor.personnelId;
    await linkSupervisor(owner, b.manager.actor.personnelId);

    const response = await api("PATCH", `/personnel/${owner}`, {
      cookie: admin.cookie,
      body: { active: false },
    });

    expect(response.status).toBe(200);
    const project = await readJson<{
      owner: { id: string; short_name: string };
    }>(
      await api("GET", `/projects/${b.projectId}`, {
        cookie: b.manager.cookie,
        headers: { [TENANT_HEADER]: b.tenantId },
      }),
    );
    expect(project.owner).toMatchObject({
      id: owner,
      short_name: b.staff1.actor.shortName,
    });
  });

  it("role menjadi staff ditolak 409 jika aktif di lebih dari 1 Tenant aktif", async () => {
    const admin = await adminActor();
    const a = await newTenantSide();
    const b = await newTenantSide();
    const manager = await createTestActor({
      role: "manager",
      memberships: [{ tenantId: a.tenantId }, { tenantId: b.tenantId }],
    });

    const response = await api(
      "PATCH",
      `/personnel/${manager.actor.personnelId}`,
      { cookie: admin.cookie, body: { role: "staff" } },
    );

    expect(response.status).toBe(409);
    expect((await readJson<ErrorBody>(response)).error.message).toBe(
      "Staff hanya boleh aktif di satu tim. Nonaktifkan keanggotaan lain dulu.",
    );
    const [row] = await getDb(env)
      .select({ role: schema.personnel.role })
      .from(schema.personnel)
      .where(eq(schema.personnel.id, manager.actor.personnelId));
    expect(row?.role).toBe("manager");
  });

  async function roleOf(personnelId: string) {
    const [row] = await getDb(env)
      .select({ role: schema.personnel.role })
      .from(schema.personnel)
      .where(eq(schema.personnel.id, personnelId));
    return row?.role;
  }

  function toStaff(admin: TestActor, personnelId: string) {
    return api("PATCH", `/personnel/${personnelId}`, {
      cookie: admin.cookie,
      body: { role: "staff" },
    });
  }

  it("role menjadi staff ditolak 400 jika keanggotaan aktif di Tenant diarsip tanpa produk", async () => {
    const admin = await adminActor();
    const archived = await insertTenant({ status: "archived" });
    const manager = await createTestActor({
      role: "manager",
      memberships: [{ tenantId: archived }],
    });
    const managerId = manager.actor.personnelId;
    const auditsBefore = await auditRowsFor("personnel", managerId);

    const response = await toStaff(admin, managerId);

    expect(response.status).toBe(400);
    expect((await readJson<ErrorBody>(response)).error.fields).toEqual({
      role: STAFF_MESSAGE,
    });
    expect(await roleOf(managerId)).toBe("manager");
    expect(await auditRowsFor("personnel", managerId)).toHaveLength(
      auditsBefore.length,
    );
  });

  it("role menjadi staff ditolak 400 jika punya produk di Tenant aktif tetapi tidak di Tenant diarsip", async () => {
    const admin = await adminActor();
    const a = await newTenantSide();
    const archived = await insertTenant({ status: "archived" });
    const manager = await createTestActor({
      role: "manager",
      memberships: [{ tenantId: a.tenantId }, { tenantId: archived }],
    });
    const managerId = manager.actor.personnelId;
    await assignProducts(managerId, [a.productId], a.tenantId);

    const rejected = await toStaff(admin, managerId);

    expect(rejected.status).toBe(400);
    expect((await readJson<ErrorBody>(rejected)).error.fields).toEqual({
      role: STAFF_MESSAGE,
    });
    expect(await roleOf(managerId)).toBe("manager");

    // Setelah keanggotaan Tenant diarsip dinonaktifkan, ubah role lolos.
    const deactivated = await patchMember(admin, archived, managerId, {
      active: false,
    });
    expect(deactivated.status).toBe(200);
    const accepted = await toStaff(admin, managerId);
    expect(accepted.status).toBe(200);
    expect(await roleOf(managerId)).toBe("staff");
  });

  it("role menjadi staff tanpa keanggotaan aktif sama sekali lolos tanpa cek produk (MT-10)", async () => {
    const admin = await adminActor();
    const manager = await createTestActor({ role: "manager", memberships: [] });

    const response = await toStaff(admin, manager.actor.personnelId);

    expect(response.status).toBe(200);
    expect(await roleOf(manager.actor.personnelId)).toBe("staff");
  });

  it("POST /personnel dengan tenant_id membuat Anggota aktif Tenant itu dengan produknya", async () => {
    const admin = await adminActor();
    const b = await newTenantSide();
    const extra = await insertProduct({ tenantId: b.tenantId });

    const response = await api("POST", "/personnel", {
      cookie: admin.cookie,
      body: {
        full_name: "Staff Baru Tim B",
        short_name: "BaruB",
        email: `baru.b.${crypto.randomUUID().slice(0, 8)}@berca.co.id`,
        role: "staff",
        tenant_id: b.tenantId,
        product_ids: [b.productId, extra],
      },
    });

    expect(response.status).toBe(201);
    const created = await readJson<PersonnelView>(response);
    expect(await membership(b.tenantId, created.id)).toMatchObject({
      active: true,
      isTenantAdmin: false,
    });
    expect((await assignmentRows(created.id)).map((r) => r.tenantId)).toEqual([
      b.tenantId,
      b.tenantId,
    ]);
    const audits = await auditRowsFor("tenant_member", created.id);
    expect(audits).toHaveLength(1);
    expect(audits[0]).toMatchObject({ action: "create", tenantId: b.tenantId });
  });
});

describe("daftar keanggotaan", () => {
  it("GET /tenants/:id/members memuat Anggota aktif dan nonaktif beserta produk Tenant itu", async () => {
    const admin = await adminActor();
    const b = await newTenantSide();
    await patchMember(admin, b.tenantId, b.staff2.actor.personnelId, {
      active: false,
    });

    const response = await api("GET", `/tenants/${b.tenantId}/members`, {
      cookie: admin.cookie,
    });

    expect(response.status).toBe(200);
    const members = await readJson<TenantMemberView[]>(response);
    const byId = new Map(members.map((m) => [m.personnel.id, m]));
    expect(byId.size).toBe(4);
    expect(byId.get(b.staff1.actor.personnelId)).toMatchObject({
      active: true,
      product_ids: [b.productId],
    });
    expect(byId.get(b.staff2.actor.personnelId)).toMatchObject({
      active: false,
      product_ids: [],
    });
    expect(byId.get(b.tenantAdmin.actor.personnelId)?.is_tenant_admin).toBe(
      true,
    );

    const missing = await api("GET", "/tenants/tnt_tidak_ada/members", {
      cookie: admin.cookie,
    });
    expect(missing.status).toBe(404);
  });
});
