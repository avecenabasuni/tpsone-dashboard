// Fondasi deal bersama (migrasi 0021): satu project bisa dipegang beberapa
// divisi, masing-masing dengan owner-nya. Baris divisi asal dijaga trigger,
// dan project terlihat dari setiap divisi yang ikut lewat `projectVisible`.
import { env } from "cloudflare:workers";
import { and, eq } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import { TENANT_HEADER } from "../../shared/tenant";
import type {
  ProjectDetailView,
  ProjectListResponse,
} from "../../shared/types";
import { getDb, schema } from "../../worker/db/client";
import { api, type ErrorBody, readJson } from "../helpers/api";
import { createTestActor, type TestActor } from "../helpers/create-test-actor";
import {
  buildTwoTenantFixture,
  type TenantSide,
} from "../helpers/tenant-fixtures";
import { AUTH_WARMUP_TIMEOUT_MS, warmUpAuth } from "../helpers/warm-up-auth";

beforeAll(warmUpAuth, AUTH_WARMUP_TIMEOUT_MS);

function scoped(actor: TestActor, tenantId: string) {
  return { cookie: actor.cookie, headers: { [TENANT_HEADER]: tenantId } };
}

async function divisionsOf(projectId: string) {
  return getDb(env)
    .select({
      tenantId: schema.projectDivisions.tenantId,
      ownerId: schema.projectDivisions.ownerId,
    })
    .from(schema.projectDivisions)
    .where(eq(schema.projectDivisions.projectId, projectId));
}

/** Project milik `a.staff1` ikut dipegang divisi B dengan owner `b.staff1`. */
async function shareWith(a: TenantSide, b: TenantSide): Promise<void> {
  await getDb(env).insert(schema.projectDivisions).values({
    projectId: a.projectId,
    tenantId: b.tenantId,
    ownerId: b.staff1.actor.personnelId,
    joinedAt: Date.now(),
    joinedBy: b.staff1.actor.personnelId,
  });
}

async function listIds(actor: TestActor, tenantId: string): Promise<string[]> {
  const response = await api("GET", "/projects?page_size=100", {
    ...scoped(actor, tenantId),
  });
  expect(response.status).toBe(200);
  return (await readJson<ProjectListResponse>(response)).items.map((p) => p.id);
}

describe("divisi asal project (trigger migrasi 0021)", () => {
  it("project baru otomatis punya baris divisi asal dengan owner-nya", async () => {
    const { a } = await buildTwoTenantFixture();
    expect(await divisionsOf(a.projectId)).toEqual([
      { tenantId: a.tenantId, ownerId: a.staff1.actor.personnelId },
    ]);
  });

  it("ganti owner project ikut mengganti owner divisi asal saja", async () => {
    const { a, b } = await buildTwoTenantFixture();
    await shareWith(a, b);
    await getDb(env)
      .update(schema.projects)
      .set({ ownerId: a.staff2.actor.personnelId })
      .where(eq(schema.projects.id, a.projectId));

    const rows = await divisionsOf(a.projectId);
    expect(rows).toHaveLength(2);
    expect(rows.find((r) => r.tenantId === a.tenantId)?.ownerId).toBe(
      a.staff2.actor.personnelId,
    );
    expect(rows.find((r) => r.tenantId === b.tenantId)?.ownerId).toBe(
      b.staff1.actor.personnelId,
    );
  });
});

describe("visibilitas project bersama", () => {
  it("owner divisi B melihat project di daftar dan detail, lengkap dengan produk dan stage", async () => {
    const { a, b } = await buildTwoTenantFixture();
    await shareWith(a, b);

    expect(await listIds(b.staff1, b.tenantId)).toContain(a.projectId);
    const detail = await api("GET", `/projects/${a.projectId}`, {
      ...scoped(b.staff1, b.tenantId),
    });
    expect(detail.status).toBe(200);
    const view = await readJson<ProjectDetailView>(detail);
    expect(view.product_ids).toEqual([a.productId]);
    expect(view.stages.map((s) => s.id)).toEqual([a.stageId]);
  });

  it("anggota B lain di luar jangkauan owner B tidak melihatnya (404)", async () => {
    const { a, b } = await buildTwoTenantFixture();
    await shareWith(a, b);

    expect(await listIds(b.staff2, b.tenantId)).not.toContain(a.projectId);
    const detail = await api("GET", `/projects/${a.projectId}`, {
      ...scoped(b.staff2, b.tenantId),
    });
    expect(detail.status).toBe(404);
    expect((await readJson<ErrorBody>(detail)).error.code).toBe("not_found");
  });

  it("tanpa baris divisi B, project A tetap tidak terlihat dari B", async () => {
    const { a, b } = await buildTwoTenantFixture();
    expect(await listIds(b.staff1, b.tenantId)).not.toContain(a.projectId);
  });

  it("admin melihat project bersama sekali saja walau dua divisinya dipilih", async () => {
    const { a, b } = await buildTwoTenantFixture();
    await shareWith(a, b);
    const admin = await createTestActor({ role: "manager", isAdmin: true });

    const response = await api("GET", "/projects?page_size=100", {
      cookie: admin.cookie,
      headers: { [TENANT_HEADER]: `${a.tenantId},${b.tenantId}` },
    });
    expect(response.status).toBe(200);
    const body = await readJson<ProjectListResponse>(response);
    expect(body.items.filter((p) => p.id === a.projectId)).toHaveLength(1);
  });
});

describe("izin edit project bersama", () => {
  it("owner divisi B boleh mengubah project; anggota B lain 404", async () => {
    const { a, b } = await buildTwoTenantFixture();
    await shareWith(a, b);

    const detail = await api("GET", `/projects/${a.projectId}`, {
      ...scoped(b.staff1, b.tenantId),
    });
    expect((await readJson<ProjectDetailView>(detail)).can_edit).toBe(true);

    const ok = await api("PATCH", `/projects/${a.projectId}`, {
      ...scoped(b.staff1, b.tenantId),
      body: { notes: "Diperbarui PS" },
    });
    expect(ok.status).toBe(200);

    const other = await api("PATCH", `/projects/${a.projectId}`, {
      ...scoped(b.staff2, b.tenantId),
      body: { notes: "Tidak boleh" },
    });
    expect(other.status).toBe(404);

    const origin = await api("PATCH", `/projects/${a.projectId}`, {
      ...scoped(a.staff1, a.tenantId),
      body: { notes: "Diperbarui TPS" },
    });
    expect(origin.status).toBe(200);
  });
});

describe("keanggotaan owner divisi", () => {
  it("owner divisi B dengan project bersama yang open tidak bisa dinonaktifkan dari B", async () => {
    const { a, b } = await buildTwoTenantFixture();
    await shareWith(a, b);
    const admin = await createTestActor({ role: "manager", isAdmin: true });
    // Project milik b.staff1 sendiri di B ditutup dulu, supaya yang tersisa
    // hanya project bersama dari A.
    await getDb(env)
      .update(schema.projects)
      .set({ isClosed: true })
      .where(
        and(
          eq(schema.projects.id, b.projectId),
          eq(schema.projects.tenantId, b.tenantId),
        ),
      );

    const response = await api(
      "PATCH",
      `/tenants/${b.tenantId}/members/${b.staff1.actor.personnelId}`,
      { cookie: admin.cookie, body: { active: false } },
    );
    expect(response.status).toBe(409);
    expect((await readJson<ErrorBody>(response)).error.message).toBe(
      "Masih ada 1 project open. Alihkan dulu lewat ganti pemilik.",
    );
  });
});
