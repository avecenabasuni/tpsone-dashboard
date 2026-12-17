// Hapus permanen Tenant (multi-tenant task 24, Req 17.1 sampai 17.3):
// Tenant aktif ditolak, pratinjau jumlah dan teks retensi, nama yang tidak
// sama persis ditolak tanpa perubahan, dan non Admin_Global 403.
import { env } from "cloudflare:workers";
import { and, eq } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import { TENANT_DELETE_RETENTION_NOTE } from "../../shared/tenant";
import type { TenantDeletePreview } from "../../shared/types";
import { getDb, schema } from "../../worker/db/client";
import { api, type ErrorBody, readJson } from "../helpers/api";
import { uploadAttachment } from "../helpers/attachment-api";
import { createTestActor, type TestActor } from "../helpers/create-test-actor";
import {
  buildTenantSide,
  insertTenant,
  snapshotSide,
  type TenantSide,
} from "../helpers/tenant-fixtures";
import { AUTH_WARMUP_TIMEOUT_MS, warmUpAuth } from "../helpers/warm-up-auth";

beforeAll(warmUpAuth, AUTH_WARMUP_TIMEOUT_MS);

async function adminActor(): Promise<TestActor> {
  return createTestActor({ role: "manager", isAdmin: true });
}

async function sideWithName(
  name: string,
  status: "active" | "archived",
): Promise<TenantSide> {
  const side = await buildTenantSide(await insertTenant({ name }));
  if (status === "archived") {
    await getDb(env)
      .update(schema.tenants)
      .set({ status: "archived", archivedAt: Date.now() })
      .where(eq(schema.tenants.id, side.tenantId));
  }
  return side;
}

function uniqueName(prefix: string): string {
  return `${prefix} ${crypto.randomUUID().slice(0, 8)}`;
}

/** Baris Tenant, jumlah audit, dan semua data sisi itu. */
async function state(side: TenantSide) {
  const db = getDb(env);
  const [tenantRows, auditRows, selectionRows] = await db.batch([
    db
      .select()
      .from(schema.tenants)
      .where(eq(schema.tenants.id, side.tenantId)),
    db.select({ id: schema.auditLog.id }).from(schema.auditLog),
    db
      .select()
      .from(schema.personnelTenantSelections)
      .where(eq(schema.personnelTenantSelections.tenantId, side.tenantId)),
  ]);
  return {
    tenantRows,
    auditCount: auditRows.length,
    selectionRows,
    side: await snapshotSide(side),
  };
}

function deleteTenant(admin: TestActor, tenantId: string, confirm: string) {
  return api("DELETE", `/tenants/${tenantId}`, {
    cookie: admin.cookie,
    body: { confirm_name: confirm },
  });
}

describe("hapus permanen Tenant (Req 17.1, 17.2, 17.3)", () => {
  it("Tenant aktif ditolak 409 tanpa perubahan data", async () => {
    const admin = await adminActor();
    const name = uniqueName("Tim Aktif");
    const side = await sideWithName(name, "active");
    const before = await state(side);

    const response = await deleteTenant(admin, side.tenantId, name);

    expect(response.status).toBe(409);
    expect((await readJson<ErrorBody>(response)).error.message).toBe(
      "Tim harus diarsip dulu.",
    );
    expect(await state(side)).toEqual(before);
  });

  it("pratinjau menampilkan jumlah per tabel dan teks retensi tanpa mengubah DB", async () => {
    const admin = await adminActor();
    const name = uniqueName("Tim Pratinjau");
    const side = await sideWithName(name, "archived");
    // Project soft delete ikut dihitung.
    await getDb(env)
      .update(schema.projects)
      .set({ deletedAt: Date.now() })
      .where(eq(schema.projects.id, side.projectId));
    const before = await state(side);

    const response = await api(
      "GET",
      `/tenants/${side.tenantId}/delete-preview`,
      { cookie: admin.cookie },
    );

    expect(response.status).toBe(200);
    const preview = await readJson<TenantDeletePreview>(response);
    expect(preview).toEqual({
      tenant: { id: side.tenantId, name },
      status: "archived",
      counts: {
        projects: 1,
        activities: 1,
        products: 1,
        // manager, Admin_Tenant, dan dua staff.
        memberships: 4,
        project_stages: 1,
        evidence: 1,
        // Admin_Tenant dan dua staff memegang produk Tenant itu.
        personnel_products: 3,
        audit_log: 0,
        project_comments: 0,
        project_attachments: 0,
      },
      retention_note: TENANT_DELETE_RETENTION_NOTE,
    });
    expect(preview.retention_note).toBe(
      "Pemulihan hanya lewat D1 Time Travel: 7 hari di paket Free, 30 hari di Workers Paid.",
    );
    expect(await state(side)).toEqual(before);
  });

  it("pratinjau Tenant yang tidak ada dibalas 404", async () => {
    const admin = await adminActor();
    const response = await api("GET", "/tenants/tnt_tidak_ada/delete-preview", {
      cookie: admin.cookie,
    });
    expect(response.status).toBe(404);
  });

  it("nama beda huruf atau spasi ditolak 400 tanpa perubahan data", async () => {
    const admin = await adminActor();
    const name = uniqueName("Tim Konfirmasi");
    const side = await sideWithName(name, "archived");
    const before = await state(side);

    for (const wrong of [
      name.toLowerCase(),
      name.toUpperCase(),
      ` ${name}`,
      `${name} `,
      name.replace(" ", "  "),
      "",
    ]) {
      const response = await deleteTenant(admin, side.tenantId, wrong);
      expect(response.status, JSON.stringify(wrong)).toBe(400);
      expect((await readJson<ErrorBody>(response)).error.fields).toEqual({
        confirm_name: "Nama tim tidak sama.",
      });
    }
    expect(await state(side)).toEqual(before);
  });

  it("non Admin_Global dibalas 403 untuk pratinjau dan hapus tanpa perubahan data", async () => {
    const name = uniqueName("Tim Terlarang");
    const side = await sideWithName(name, "archived");
    const before = await state(side);

    for (const actor of [side.manager, side.tenantAdmin, side.staff1]) {
      const preview = await api(
        "GET",
        `/tenants/${side.tenantId}/delete-preview`,
        { cookie: actor.cookie },
      );
      expect(preview.status).toBe(403);
      const response = await deleteTenant(actor, side.tenantId, name);
      expect(response.status).toBe(403);
      expect((await readJson<ErrorBody>(response)).error.code).toBe(
        "forbidden",
      );
    }
    expect(await state(side)).toEqual(before);
  });

  it("nama sama persis menghapus Tenant dan ulangan dibalas 404 tanpa tulisan", async () => {
    const admin = await adminActor();
    const name = uniqueName("Tim Dihapus");
    const side = await sideWithName(name, "archived");

    const response = await deleteTenant(admin, side.tenantId, name);

    expect(response.status).toBe(200);
    expect(await readJson<{ id: string }>(response)).toEqual({
      id: side.tenantId,
    });
    const after = await state(side);
    expect(after.tenantRows).toEqual([]);
    const [certification] = after.side.certificationRows.filter(
      (row) => row.id === side.certificationId,
    );
    expect(certification?.productId).toBeNull();

    const again = await deleteTenant(admin, side.tenantId, name);
    expect(again.status).toBe(404);
    expect(await state(side)).toEqual(after);
  });

  it("referensi silang dari Tenant lain ditolak 409 tanpa perubahan data", async () => {
    const admin = await adminActor();
    const name = uniqueName("Tim Dirujuk");
    const side = await sideWithName(name, "archived");
    const other = await buildTenantSide(await insertTenant());
    // Data rusak: project Tenant lain menunjuk produk Tenant yang dihapus.
    await getDb(env).insert(schema.projectProducts).values({
      projectId: other.projectId,
      productId: side.productId,
      tenantId: other.tenantId,
    });
    const before = await state(side);

    const response = await deleteTenant(admin, side.tenantId, name);

    expect(response.status).toBe(409);
    expect((await readJson<ErrorBody>(response)).error.message).toBe(
      "Data tim ini masih dirujuk tim lain.",
    );
    expect(await state(side)).toEqual(before);
  });
});

describe("hapus Tenant membawa komentar dan lampiran deal", () => {
  async function comment(actor: TestActor, projectId: string, body: string) {
    const response = await api("POST", `/projects/${projectId}/comments`, {
      cookie: actor.cookie,
      body: { body },
    });
    expect(response.status).toBe(201);
  }

  async function attach(actor: TestActor, projectId: string, name: string) {
    const response = await uploadAttachment(projectId, {
      cookie: actor.cookie,
      name,
    });
    expect(response.status).toBe(201);
    const view = await readJson<{ id: string }>(response);
    return { id: view.id, key: `projects/${projectId}/${view.id}` };
  }

  /** Project kedua (soft delete) di Tenant itu, dengan komentar dan lampiran. */
  async function seedDeletedProject(side: TenantSide) {
    const db = getDb(env);
    const now = Date.now();
    const projectId = `prj_del_${crypto.randomUUID().slice(0, 8)}`;
    const attachmentId = crypto.randomUUID();
    const key = `projects/${projectId}/${attachmentId}`;
    await db.insert(schema.projects).values({
      id: projectId,
      customerId: side.customerId,
      ownerId: side.staff1.actor.personnelId,
      currentStage: "presentation",
      createdBy: side.staff1.actor.personnelId,
      createdAt: now,
      updatedAt: now,
      deletedAt: now,
      tenantId: side.tenantId,
    });
    await db.insert(schema.projectComments).values({
      id: crypto.randomUUID(),
      projectId,
      authorPersonnelId: side.staff1.actor.personnelId,
      body: "komentar project terhapus",
      createdAt: now,
      updatedAt: now,
    });
    await db.insert(schema.projectAttachments).values({
      id: attachmentId,
      projectId,
      uploaderPersonnelId: side.staff1.actor.personnelId,
      fileName: "lama.pdf",
      contentType: "application/pdf",
      size: 4,
      storageKey: key,
      createdAt: now,
      deletedAt: null,
    });
    await env.ATTACHMENTS.put(key, new Uint8Array([1, 2, 3, 4]));
    return { projectId, attachmentId, key };
  }

  async function rowsFor(table: "comments" | "attachments", ids: string[]) {
    const db = getDb(env);
    const t =
      table === "comments" ? schema.projectComments : schema.projectAttachments;
    const rows = await db.select({ projectId: t.projectId }).from(t);
    return rows.filter((row) => ids.includes(row.projectId)).length;
  }

  it("pratinjau menghitung komentar dan lampiran (termasuk project soft delete); hapus menghapus baris dan objek R2; Tenant lain utuh", async () => {
    const admin = await adminActor();
    const name = uniqueName("Tim Lampiran");
    const side = await buildTenantSide(await insertTenant({ name }));
    const other = await buildTenantSide(await insertTenant());

    await comment(side.staff1, side.projectId, "satu");
    await comment(side.staff1, side.projectId, "dua");
    const live1 = await attach(side.staff1, side.projectId, "a.pdf");
    const live2 = await attach(side.staff1, side.projectId, "b.pdf");
    const gone = await attach(side.staff1, side.projectId, "c.pdf");
    // Lampiran yang sudah dihapus pengguna: baris soft delete tetap dihitung.
    const removed = await api(
      "DELETE",
      `/projects/${side.projectId}/attachments/${gone.id}`,
      { cookie: side.staff1.cookie },
    );
    expect(removed.status).toBe(200);
    const deletedProject = await seedDeletedProject(side);

    await comment(other.staff1, other.projectId, "milik tim lain");
    const otherAttachment = await attach(
      other.staff1,
      other.projectId,
      "o.pdf",
    );

    await getDb(env)
      .update(schema.tenants)
      .set({ status: "archived", archivedAt: Date.now() })
      .where(eq(schema.tenants.id, side.tenantId));

    const previewResponse = await api(
      "GET",
      `/tenants/${side.tenantId}/delete-preview`,
      { cookie: admin.cookie },
    );
    expect(previewResponse.status).toBe(200);
    const preview = await readJson<TenantDeletePreview>(previewResponse);
    expect(preview.counts.project_comments).toBe(3);
    expect(preview.counts.project_attachments).toBe(4);

    const projectIds = [side.projectId, deletedProject.projectId];
    const response = await deleteTenant(admin, side.tenantId, name);
    expect(response.status).toBe(200);

    expect(await rowsFor("comments", projectIds)).toBe(0);
    expect(await rowsFor("attachments", projectIds)).toBe(0);
    for (const key of [live1.key, live2.key, gone.key, deletedProject.key]) {
      expect(await env.ATTACHMENTS.head(key), key).toBeNull();
    }

    expect(await rowsFor("comments", [other.projectId])).toBe(1);
    expect(await rowsFor("attachments", [other.projectId])).toBe(1);
    expect(await env.ATTACHMENTS.head(otherAttachment.key)).not.toBeNull();

    const [audit] = await getDb(env)
      .select()
      .from(schema.auditLog)
      .where(
        and(
          eq(schema.auditLog.entity, "tenant"),
          eq(schema.auditLog.entityId, side.tenantId),
          eq(schema.auditLog.action, "delete"),
        ),
      );
    const counts = JSON.parse(audit?.changesJson ?? "{}").counts;
    expect(counts.project_comments).toBe(3);
    expect(counts.project_attachments).toBe(4);
    expect(counts.projects).toBe(2);
  });

  it("Tenant tanpa lampiran dihapus tanpa menyentuh objek R2 lain", async () => {
    const admin = await adminActor();
    const name = uniqueName("Tim Kosong");
    const side = await sideWithName(name, "archived");
    const other = await buildTenantSide(await insertTenant());
    const keep = await attach(other.staff1, other.projectId, "tetap.pdf");

    const response = await deleteTenant(admin, side.tenantId, name);
    expect(response.status).toBe(200);
    expect(await env.ATTACHMENTS.head(keep.key)).not.toBeNull();
  });
});
