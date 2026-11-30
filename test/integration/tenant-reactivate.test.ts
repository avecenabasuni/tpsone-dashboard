// Aktifkan kembali Tenant diarsip (multi-tenant task 23, Req 16.6 sampai
// 16.10): pratinjau read-only, aktifkan kembali tidak pernah ditolak, staff
// yang aktif di Tenant lain dinonaktifkan, dan Anggota lain kembali utuh.
import { env } from "cloudflare:workers";
import { and, eq } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import type { ReactivationPreview, TenantView } from "../../shared/types";
import { getDb, schema } from "../../worker/db/client";
import { api, readJson } from "../helpers/api";
import { createTestActor, type TestActor } from "../helpers/create-test-actor";
import { auditRowsFor } from "../helpers/seed-data";
import {
  buildTenantSide,
  insertTenant,
  snapshotSide,
  type TenantSide,
} from "../helpers/tenant-fixtures";
import { AUTH_WARMUP_TIMEOUT_MS, warmUpAuth } from "../helpers/warm-up-auth";

beforeAll(warmUpAuth, AUTH_WARMUP_TIMEOUT_MS);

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

/**
 * Tenant A diarsip, lalu `a.staff1` (pemilik project open di A) dipindah ke
 * Tenant aktif B lewat rute keanggotaan (Req 16.5).
 */
async function archivedWithMovedStaff(): Promise<{
  admin: TestActor;
  a: TenantSide;
  b: TenantSide;
}> {
  const admin = await createTestActor({ role: "manager", isAdmin: true });
  const a = await buildTenantSide(await insertTenant());
  const b = await buildTenantSide(await insertTenant());
  const archived = await api("POST", `/tenants/${a.tenantId}/archive`, {
    cookie: admin.cookie,
  });
  expect(archived.status).toBe(200);
  const moved = await api("POST", `/tenants/${b.tenantId}/members`, {
    cookie: admin.cookie,
    body: {
      personnel_id: a.staff1.actor.personnelId,
      product_ids: [b.productId],
    },
  });
  expect(moved.status).toBe(201);
  return { admin, a, b };
}

async function tableCounts() {
  const db = getDb(env);
  const [tenantRows, memberRows, assignmentRows, auditRows] = await db.batch([
    db.select().from(schema.tenants),
    db.select().from(schema.tenantMembers),
    db.select().from(schema.personnelProducts),
    db.select({ id: schema.auditLog.id }).from(schema.auditLog),
  ]);
  return { tenantRows, memberRows, assignmentRows, auditRows };
}

describe("pratinjau aktifkan kembali (Req 16.6)", () => {
  it("menampilkan staff yang aktif di Tenant lain dengan jumlah project open, tanpa mengubah DB", async () => {
    const { admin, a, b } = await archivedWithMovedStaff();
    const before = await tableCounts();

    const response = await api(
      "GET",
      `/tenants/${a.tenantId}/reactivation-preview`,
      { cookie: admin.cookie },
    );

    expect(response.status).toBe(200);
    const preview = await readJson<ReactivationPreview>(response);
    expect(preview.tenant).toMatchObject({
      id: a.tenantId,
      status: "archived",
    });
    expect(preview.deactivations).toEqual([
      {
        personnel: {
          id: a.staff1.actor.personnelId,
          full_name: a.staff1.actor.fullName,
          short_name: a.staff1.actor.shortName,
        },
        active_in: { id: b.tenantId, name: expect.any(String) },
        open_projects: 1,
      },
    ]);
    expect(await tableCounts()).toEqual(before);
  });

  it("Tenant tanpa konflik memberi daftar kosong, Tenant yang tidak ada 404", async () => {
    const admin = await createTestActor({ role: "manager", isAdmin: true });
    const a = await buildTenantSide(await insertTenant({ status: "archived" }));

    const preview = await readJson<ReactivationPreview>(
      await api("GET", `/tenants/${a.tenantId}/reactivation-preview`, {
        cookie: admin.cookie,
      }),
    );
    expect(preview.deactivations).toEqual([]);

    const missing = await api(
      "GET",
      "/tenants/tnt_tidak_ada/reactivation-preview",
      { cookie: admin.cookie },
    );
    expect(missing.status).toBe(404);
  });
});

describe("aktifkan kembali (Req 16.7 sampai 16.10)", () => {
  it("tidak ditolak walaupun ada project open, menonaktifkan staff yang aktif di Tenant lain, dan memulihkan Anggota lain", async () => {
    const { admin, a, b } = await archivedWithMovedStaff();
    const moved = a.staff1.actor.personnelId;
    const before = await snapshotSide(a);

    const response = await api("POST", `/tenants/${a.tenantId}/reactivate`, {
      cookie: admin.cookie,
    });

    expect(response.status).toBe(200);
    expect(await readJson<TenantView>(response)).toMatchObject({
      id: a.tenantId,
      status: "active",
      archived_at: null,
    });

    // Staff yang aktif di B dinonaktifkan di A dan produk A-nya dilepas.
    expect(await membership(a.tenantId, moved)).toMatchObject({
      active: false,
      isTenantAdmin: false,
    });
    expect((await membership(b.tenantId, moved))?.active).toBe(true);
    const assignments = await getDb(env)
      .select()
      .from(schema.personnelProducts)
      .where(eq(schema.personnelProducts.personnelId, moved));
    expect(assignments.map((r) => r.tenantId)).toEqual([b.tenantId]);
    const [memberAudit] = (await auditRowsFor("tenant_member", moved)).filter(
      (row) => row.tenantId === a.tenantId,
    );
    expect(JSON.parse(memberAudit?.changesJson ?? "{}")).toMatchObject({
      before: { active: true },
      after: { active: false, is_tenant_admin: false },
      released_product_ids: [a.productId],
    });
    const tenantAudit = (await auditRowsFor("tenant", a.tenantId)).at(-1);
    expect(JSON.parse(tenantAudit?.changesJson ?? "{}")).toMatchObject({
      after: { status: "active" },
      deactivated_count: 1,
    });

    // Data bisnis, termasuk project open milik staff itu, tetap ada.
    const after = await snapshotSide(a);
    expect(after.projectRows).toEqual(before.projectRows);
    expect(after.stageRows).toEqual(before.stageRows);
    expect(after.activityRows).toEqual(before.activityRows);
    expect(after.evidenceRows).toEqual(before.evidenceRows);

    // Anggota lain kembali dengan peran dan penugasan yang tersimpan.
    const others = [a.manager, a.tenantAdmin, a.staff2].map(
      (p) => p.actor.personnelId,
    );
    expect(
      after.membershipRows.filter((m) => others.includes(m.personnelId)),
    ).toEqual(
      before.membershipRows.filter((m) => others.includes(m.personnelId)),
    );
    expect(after.assignmentRows.filter((r) => r.personnelId !== moved)).toEqual(
      before.assignmentRows.filter((r) => r.personnelId !== moved),
    );
    const me = await readJson<{ tenants: { access: { id: string }[] } }>(
      await api("GET", "/me", { cookie: a.staff2.cookie }),
    );
    expect(me.tenants.access.map((t) => t.id)).toContain(a.tenantId);
  });

  it("Tenant yang sudah aktif dikembalikan tanpa tulisan", async () => {
    const admin = await createTestActor({ role: "manager", isAdmin: true });
    const tenantId = await insertTenant();
    const auditBefore = await auditRowsFor("tenant", tenantId);

    const response = await api("POST", `/tenants/${tenantId}/reactivate`, {
      cookie: admin.cookie,
    });

    expect(response.status).toBe(200);
    expect((await readJson<TenantView>(response)).status).toBe("active");
    expect(await auditRowsFor("tenant", tenantId)).toEqual(auditBefore);
  });
});
