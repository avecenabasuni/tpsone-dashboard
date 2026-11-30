// Hapus permanen Tenant (multi-tenant task 24, Req 17.1 sampai 17.3):
// Tenant aktif ditolak, pratinjau jumlah dan teks retensi, nama yang tidak
// sama persis ditolak tanpa perubahan, dan non Admin_Global 403.
import { env } from "cloudflare:workers";
import { eq } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import { TENANT_DELETE_RETENTION_NOTE } from "../../shared/tenant";
import type { TenantDeletePreview } from "../../shared/types";
import { getDb, schema } from "../../worker/db/client";
import { api, type ErrorBody, readJson } from "../helpers/api";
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
