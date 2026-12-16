// Pengelolaan Tenant: GET/POST /api/tenants, PATCH /api/tenants/:id, dan
// POST /api/tenants/:id/archive (Req 1.1 sampai 1.5, 16.1 sampai 16.4). Kasus
// anti bocor (non Admin_Global -> 403) ada di tenant-isolation.test.ts.
import { env } from "cloudflare:workers";
import { and, eq } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import { TENANT_NAME_MAX } from "../../shared/tenant";
import type { MeResponse, TenantView } from "../../shared/types";
import { getDb, schema } from "../../worker/db/client";
import { api, type ErrorBody, readJson } from "../helpers/api";
import { createTestActor, type TestActor } from "../helpers/create-test-actor";
import {
  addMembership,
  buildTenantSide,
  insertTenant,
  snapshotSide,
} from "../helpers/tenant-fixtures";
import { AUTH_WARMUP_TIMEOUT_MS, warmUpAuth } from "../helpers/warm-up-auth";

beforeAll(warmUpAuth, AUTH_WARMUP_TIMEOUT_MS);

let counter = 0;
function uniqueName(label = "Tim"): string {
  counter += 1;
  return `${label} ${counter}-${crypto.randomUUID().slice(0, 8)}`;
}

async function createAdmin(): Promise<TestActor> {
  return createTestActor({ role: "admin", isAdmin: true, memberships: [] });
}

async function createTenantVia(admin: TestActor, name: string) {
  return api("POST", "/tenants", { cookie: admin.cookie, body: { name } });
}

async function auditOf(tenantId: string) {
  return getDb(env)
    .select()
    .from(schema.auditLog)
    .where(
      and(
        eq(schema.auditLog.entity, "tenant"),
        eq(schema.auditLog.entityId, tenantId),
      ),
    );
}

describe("POST /api/tenants", () => {
  it("membuat Tenant aktif dan mencatat audit ber-tenant_id Tenant itu", async () => {
    const admin = await createAdmin();
    const name = uniqueName("TPS");
    const response = await createTenantVia(admin, `  ${name}  `);
    expect(response.status).toBe(201);
    const created = await readJson<TenantView>(response);
    expect(created).toMatchObject({
      name,
      division: "tps",
      status: "active",
      archived_at: null,
      active_member_count: 0,
    });

    const row = await getDb(env).query.tenants.findFirst({
      where: eq(schema.tenants.id, created.id),
    });
    expect(row?.createdBy).toBe(admin.actor.personnelId);

    const audit = await auditOf(created.id);
    expect(audit).toHaveLength(1);
    expect(audit[0]).toMatchObject({
      tenantId: created.id,
      action: "create",
      actorPersonnelId: admin.actor.personnelId,
      source: "manual",
    });
    expect(JSON.parse(audit[0]?.changesJson ?? "{}")).toEqual({
      after: { name, division: "tps", status: "active" },
    });
  });

  it("menerima nama 1 dan 60 karakter, menolak 0 dan 61 karakter dengan 400", async () => {
    const admin = await createAdmin();
    const suffix = crypto.randomUUID().slice(0, 8);
    const sixty = `${suffix}${"a".repeat(TENANT_NAME_MAX - suffix.length)}`;
    expect(sixty).toHaveLength(60);
    expect((await createTenantVia(admin, sixty)).status).toBe(201);

    for (const name of ["", "   ", `${sixty}b`]) {
      const before = await getDb(env).select().from(schema.tenants);
      const response = await createTenantVia(admin, name);
      expect(response.status).toBe(400);
      expect((await readJson<ErrorBody>(response)).error.code).toBe(
        "validation",
      );
      expect(await getDb(env).select().from(schema.tenants)).toHaveLength(
        before.length,
      );
    }
  });

  it("menerima nama tepat 1 karakter", async () => {
    const admin = await createAdmin();
    const response = await createTenantVia(admin, "Ж");
    expect(response.status).toBe(201);
    expect((await readJson<TenantView>(response)).name).toBe("Ж");
  });

  it("menolak nama yang sama tanpa membedakan huruf besar/kecil dengan 409", async () => {
    const admin = await createAdmin();
    const name = uniqueName("Tim Dua");
    const first = await createTenantVia(admin, name);
    expect(first.status).toBe(201);
    const before = await getDb(env).select().from(schema.tenants);

    for (const variant of [name.toUpperCase(), name.toLowerCase(), name]) {
      const response = await createTenantVia(admin, variant);
      expect(response.status).toBe(409);
      expect((await readJson<ErrorBody>(response)).error.code).toBe("conflict");
    }
    expect(await getDb(env).select().from(schema.tenants)).toHaveLength(
      before.length,
    );
  });

  it("menolak body tanpa name dengan 400", async () => {
    const admin = await createAdmin();
    const response = await api("POST", "/tenants", {
      cookie: admin.cookie,
      body: {},
    });
    expect(response.status).toBe(400);
  });
});

describe("PATCH /api/tenants/:id", () => {
  it("mengganti nama dan mencatat nama lama dan baru", async () => {
    const admin = await createAdmin();
    const oldName = uniqueName("Lama");
    const newName = uniqueName("Baru");
    const created = await readJson<TenantView>(
      await createTenantVia(admin, oldName),
    );

    const response = await api("PATCH", `/tenants/${created.id}`, {
      cookie: admin.cookie,
      body: { name: newName },
    });
    expect(response.status).toBe(200);
    expect((await readJson<TenantView>(response)).name).toBe(newName);

    const audit = (await auditOf(created.id)).filter(
      (row) => row.action === "update",
    );
    expect(audit).toHaveLength(1);
    expect(audit[0]?.tenantId).toBe(created.id);
    expect(JSON.parse(audit[0]?.changesJson ?? "{}")).toEqual({
      before: { name: oldName },
      after: { name: newName },
    });
  });

  it("menolak nama milik Tenant lain dengan 409 dan membolehkan ganti huruf besar/kecil sendiri", async () => {
    const admin = await createAdmin();
    const nameA = uniqueName("Satu");
    const nameB = uniqueName("Dua");
    const a = await readJson<TenantView>(await createTenantVia(admin, nameA));
    await createTenantVia(admin, nameB);

    const clash = await api("PATCH", `/tenants/${a.id}`, {
      cookie: admin.cookie,
      body: { name: nameB.toUpperCase() },
    });
    expect(clash.status).toBe(409);
    const unchanged = await getDb(env).query.tenants.findFirst({
      where: eq(schema.tenants.id, a.id),
    });
    expect(unchanged?.name).toBe(nameA);
    expect(
      (await auditOf(a.id)).filter((row) => row.action === "update"),
    ).toHaveLength(0);

    const recase = await api("PATCH", `/tenants/${a.id}`, {
      cookie: admin.cookie,
      body: { name: nameA.toUpperCase() },
    });
    expect(recase.status).toBe(200);
  });

  it("memvalidasi batas nama dan 404 untuk Tenant yang tidak ada", async () => {
    const admin = await createAdmin();
    const created = await readJson<TenantView>(
      await createTenantVia(admin, uniqueName()),
    );
    const tooLong = await api("PATCH", `/tenants/${created.id}`, {
      cookie: admin.cookie,
      body: { name: "x".repeat(TENANT_NAME_MAX + 1) },
    });
    expect(tooLong.status).toBe(400);

    const missing = await api("PATCH", "/tenants/tnt_tidak_ada", {
      cookie: admin.cookie,
      body: { name: uniqueName() },
    });
    expect(missing.status).toBe(404);
  });
});

describe("GET /api/tenants", () => {
  it("menampilkan Tenant aktif dan diarsip dengan jumlah Anggota aktif", async () => {
    const admin = await createAdmin();
    const tenantId = await insertTenant({ name: uniqueName("Daftar") });
    const archivedId = await insertTenant({
      name: uniqueName("Arsip"),
      status: "archived",
    });
    const active1 = await createTestActor({ memberships: [{ tenantId }] });
    await createTestActor({ memberships: [{ tenantId, active: false }] });
    await createTestActor({ memberships: [{ tenantId: archivedId }] });
    await createTestActor({ memberships: [{ tenantId: archivedId }] });
    expect(active1.actor.personnelId).toBeTruthy();

    const response = await api("GET", "/tenants", { cookie: admin.cookie });
    expect(response.status).toBe(200);
    const items = await readJson<TenantView[]>(response);
    const byId = new Map(items.map((item) => [item.id, item]));

    expect(byId.get(tenantId)).toMatchObject({
      status: "active",
      archived_at: null,
      active_member_count: 1,
    });
    const archived = byId.get(archivedId);
    expect(archived).toMatchObject({
      status: "archived",
      active_member_count: 2,
    });
    expect(archived?.archived_at).toBeTypeOf("number");
    expect(byId.has("tnt_tps1")).toBe(true);
  });

  it("dapat dibuka Admin_Global tanpa Tenant aktif", async () => {
    const admin = await createAdmin();
    const response = await api("GET", "/tenants", { cookie: admin.cookie });
    expect(response.status).toBe(200);
  });
});

describe("POST /api/tenants/:id/archive", () => {
  it("mengarsip tanpa mengubah keanggotaan, peran, penugasan, dan data", async () => {
    const admin = await createAdmin();
    const created = await readJson<TenantView>(
      await createTenantVia(admin, uniqueName("Bubar")),
    );
    const side = await buildTenantSide(created.id);
    const before = await snapshotSide(side);

    const response = await api("POST", `/tenants/${created.id}/archive`, {
      cookie: admin.cookie,
    });
    expect(response.status).toBe(200);
    const view = await readJson<TenantView>(response);
    expect(view.status).toBe("archived");
    expect(view.archived_at).toBeTypeOf("number");
    expect(view.active_member_count).toBe(4);

    expect(await snapshotSide(side)).toEqual(before);
    const audit = (await auditOf(created.id)).filter(
      (row) => row.action === "update",
    );
    expect(audit).toHaveLength(1);
    expect(audit[0]?.tenantId).toBe(created.id);
    expect(JSON.parse(audit[0]?.changesJson ?? "{}")).toMatchObject({
      before: { status: "active" },
      after: { status: "archived" },
    });
  });

  it("arsip kedua dibalas 200 tanpa tulisan dan tanpa audit baru", async () => {
    const admin = await createAdmin();
    const created = await readJson<TenantView>(
      await createTenantVia(admin, uniqueName()),
    );
    const first = await readJson<TenantView>(
      await api("POST", `/tenants/${created.id}/archive`, {
        cookie: admin.cookie,
      }),
    );
    const auditCount = (await auditOf(created.id)).length;

    const second = await api("POST", `/tenants/${created.id}/archive`, {
      cookie: admin.cookie,
    });
    expect(second.status).toBe(200);
    expect(await readJson<TenantView>(second)).toEqual(first);
    expect(await auditOf(created.id)).toHaveLength(auditCount);
  });

  it("404 untuk Tenant yang tidak ada", async () => {
    const admin = await createAdmin();
    const response = await api("POST", "/tenants/tnt_tidak_ada/archive", {
      cookie: admin.cookie,
    });
    expect(response.status).toBe(404);
  });

  it("mengeluarkan Tenant dari akses semua actor dan datanya dibalas 404", async () => {
    const admin = await createAdmin();
    const created = await readJson<TenantView>(
      await createTenantVia(admin, uniqueName("Keluar")),
    );
    const side = await buildTenantSide(created.id);
    // Manager atasan pemilik project, supaya project terbaca sebelum arsip.
    await getDb(env)
      .update(schema.personnel)
      .set({ supervisorId: side.manager.actor.personnelId })
      .where(eq(schema.personnel.id, side.staff1.actor.personnelId));
    // Admin_Global juga Anggota supaya terlihat bahwa arsip mengeluarkannya.
    await addMembership(admin.actor.personnelId, created.id);

    const accessOf = async (actor: TestActor) =>
      (
        await readJson<MeResponse>(
          await api("GET", "/me", { cookie: actor.cookie }),
        )
      ).tenants.access.map((t) => t.id);

    for (const actor of [side.manager, side.staff1, admin]) {
      expect(await accessOf(actor)).toContain(created.id);
    }
    const open = await api("GET", `/projects/${side.projectId}`, {
      cookie: side.manager.cookie,
    });
    expect(open.status).toBe(200);

    expect(
      (
        await api("POST", `/tenants/${created.id}/archive`, {
          cookie: admin.cookie,
        })
      ).status,
    ).toBe(200);

    for (const actor of [side.manager, side.tenantAdmin, side.staff1, admin]) {
      expect(await accessOf(actor)).not.toContain(created.id);
    }

    // Actor yang masih punya Tenant aktif lain: data Tenant diarsip 404.
    const other = await insertTenant();
    await addMembership(side.manager.actor.personnelId, other);
    await addMembership(admin.actor.personnelId, other);
    for (const actor of [side.manager, admin]) {
      const detail = await api("GET", `/projects/${side.projectId}`, {
        cookie: actor.cookie,
      });
      expect(detail.status).toBe(404);
      const write = await api("DELETE", `/projects/${side.projectId}`, {
        cookie: actor.cookie,
      });
      expect(write.status).toBe(404);
    }
    const stillThere = await getDb(env).query.projects.findFirst({
      where: eq(schema.projects.id, side.projectId),
    });
    expect(stillThere).toBeDefined();
  });

  it("Anggota tanpa Tenant aktif lain mendapat access kosong dan data 403", async () => {
    const admin = await createAdmin();
    const created = await readJson<TenantView>(
      await createTenantVia(admin, uniqueName("Sendiri")),
    );
    const side = await buildTenantSide(created.id);
    await api("POST", `/tenants/${created.id}/archive`, {
      cookie: admin.cookie,
    });

    const me = await readJson<MeResponse>(
      await api("GET", "/me", { cookie: side.staff1.cookie }),
    );
    expect(me.tenants.access).toEqual([]);
    expect(me.tenants.selected).toEqual([]);

    const data = await api("GET", "/projects", { cookie: side.staff1.cookie });
    expect(data.status).toBe(403);
  });
});

describe("divisi tim (TPS/PS)", () => {
  it("membuat tim PS, mengubah divisinya, dan mengaudit hanya field yang berubah", async () => {
    const admin = await createAdmin();
    const name = uniqueName("PS");
    const response = await api("POST", "/tenants", {
      cookie: admin.cookie,
      body: { name, division: "ps" },
    });
    expect(response.status).toBe(201);
    const created = await readJson<TenantView>(response);
    expect(created.division).toBe("ps");

    const patched = await api("PATCH", `/tenants/${created.id}`, {
      cookie: admin.cookie,
      body: { name, division: "tps" },
    });
    expect(patched.status).toBe(200);
    expect((await readJson<TenantView>(patched)).division).toBe("tps");

    const updates = (await auditOf(created.id)).filter(
      (row) => row.action === "update",
    );
    expect(updates).toHaveLength(1);
    expect(JSON.parse(updates[0]?.changesJson ?? "{}")).toEqual({
      before: { division: "ps" },
      after: { division: "tps" },
    });
  });

  it("PATCH tanpa division mempertahankan divisi lama", async () => {
    const admin = await createAdmin();
    const created = await readJson<TenantView>(
      await api("POST", "/tenants", {
        cookie: admin.cookie,
        body: { name: uniqueName("PS"), division: "ps" },
      }),
    );
    const renamed = await api("PATCH", `/tenants/${created.id}`, {
      cookie: admin.cookie,
      body: { name: uniqueName("PS Baru") },
    });
    expect((await readJson<TenantView>(renamed)).division).toBe("ps");
  });

  it("menolak divisi selain tps/ps dengan 400", async () => {
    const admin = await createAdmin();
    const response = await api("POST", "/tenants", {
      cookie: admin.cookie,
      body: { name: uniqueName(), division: "sales" },
    });
    expect(response.status).toBe(400);
  });

  it("GET /api/me mengirim divisi tiap tim di Tenant_Akses", async () => {
    const admin = await createAdmin();
    const created = await readJson<TenantView>(
      await api("POST", "/tenants", {
        cookie: admin.cookie,
        body: { name: uniqueName("PS"), division: "ps" },
      }),
    );
    const me = await readJson<MeResponse>(
      await api("GET", "/me", { cookie: admin.cookie }),
    );
    expect(
      me.tenants.access.find((tenant) => tenant.id === created.id)?.division,
    ).toBe("ps");
  });
});
