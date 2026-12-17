// Riwayat perubahan deal: disusun dari audit_log project dan project_stage.
import { env } from "cloudflare:workers";
import { eq } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import type { ProjectHistoryEntry, ProjectView } from "../../shared/types";
import { getDb, schema } from "../../worker/db/client";
import { api, readJson } from "../helpers/api";
import { createTestActor, type TestActor } from "../helpers/create-test-actor";
import {
  addStage,
  createCustomerFor,
  createOwnedProject,
  createSalesFor,
  deleteStage,
  jakartaOffset,
  patchStage,
  readDetail,
  stageIdOf,
} from "../helpers/project-fixtures";
import { assignProducts, insertProduct } from "../helpers/seed-data";
import {
  buildTwoTenantFixture,
  insertTenant,
} from "../helpers/tenant-fixtures";
import { AUTH_WARMUP_TIMEOUT_MS, warmUpAuth } from "../helpers/warm-up-auth";

beforeAll(warmUpAuth, AUTH_WARMUP_TIMEOUT_MS);

const tick = () => new Promise((resolve) => setTimeout(resolve, 5));

async function history(
  actor: TestActor,
  projectId: string,
): Promise<ProjectHistoryEntry[]> {
  const response = await api("GET", `/projects/${projectId}/history`, {
    cookie: actor.cookie,
  });
  expect(response.status).toBe(200);
  return (await readJson<{ items: ProjectHistoryEntry[] }>(response)).items;
}

async function patchProject(
  actor: TestActor,
  id: string,
  body: Record<string, unknown>,
): Promise<ProjectView> {
  const response = await api("PATCH", `/projects/${id}`, {
    cookie: actor.cookie,
    body,
  });
  expect(response.status).toBe(200);
  await tick();
  return readJson<ProjectView>(response);
}

function change(entry: ProjectHistoryEntry | undefined, field: string) {
  return entry?.changes.find((c) => c.field === field);
}

describe("GET /api/projects/:id/history", () => {
  it("project baru: satu entri created oleh pembuatnya", async () => {
    const { staff, project } = await createOwnedProject();
    const items = await history(staff, project.id);
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({
      kind: "created",
      detail: null,
      changes: [],
      source: "manual",
      actor: {
        id: staff.actor.personnelId,
        short_name: staff.actor.shortName,
      },
    });
  });

  it("beberapa PATCH: terbaru dulu, dengan nilai lama dan baru", async () => {
    const { staff, project } = await createOwnedProject({
      body: { notes: "Catatan awal", deal_value: 1000 },
    });
    await tick();
    await patchProject(staff, project.id, { notes: "Catatan baru" });
    await patchProject(staff, project.id, { deal_value: 2500 });

    const items = await history(staff, project.id);
    expect(items.map((e) => e.kind)).toEqual(["updated", "updated", "created"]);
    expect(change(items[0], "deal_value")).toEqual({
      field: "deal_value",
      before: 1000,
      after: 2500,
    });
    expect(change(items[1], "notes")).toEqual({
      field: "notes",
      before: "Catatan awal",
      after: "Catatan baru",
    });
    for (let i = 1; i < items.length; i += 1) {
      expect(items[i - 1]?.at).toBeGreaterThanOrEqual(items[i]?.at ?? 0);
    }
  });

  it("ganti owner: nilai ID diganti nama lengkap personnel", async () => {
    const { staff, project, productId } = await createOwnedProject();
    const successor = await createTestActor({ role: "staff" });
    await assignProducts(successor.actor.personnelId, [productId]);
    const admin = await createTestActor({ role: "manager", isAdmin: true });
    await tick();

    await patchProject(admin, project.id, {
      owner_id: successor.actor.personnelId,
    });

    const [latest] = await history(admin, project.id);
    expect(latest?.kind).toBe("updated");
    expect(latest?.actor?.id).toBe(admin.actor.personnelId);
    expect(change(latest, "owner_id")).toEqual({
      field: "owner_id",
      before: staff.actor.fullName,
      after: successor.actor.fullName,
    });
  });

  it("ganti customer dan sales: ID diganti nama", async () => {
    const { staff, project } = await createOwnedProject();
    const before = await readDetail(staff, project.id);
    const newCustomerId = await createCustomerFor(
      staff,
      "Customer Baru Riwayat",
    );
    const newSalesId = await createSalesFor(staff);
    await tick();
    const updated = await patchProject(staff, project.id, {
      customer_id: newCustomerId,
      sales_person_id: newSalesId,
    });

    const [latest] = await history(staff, project.id);
    expect(change(latest, "customer_id")).toEqual({
      field: "customer_id",
      before: before.customer.name,
      after: "Customer Baru Riwayat",
    });
    const salesChange = change(latest, "sales_person_id");
    expect(salesChange?.before).toBe(before.sales_person?.name);
    expect(salesChange?.after).toBe(updated.sales_person?.name);
  });

  it("ganti produk: satu perubahan 'products' berisi nama produk dilepas dan ditambah", async () => {
    const { staff, project, productId } = await createOwnedProject();
    const newProductId = await insertProduct({ name: "Produk Pengganti" });
    await assignProducts(staff.actor.personnelId, [newProductId]);
    const [oldProduct] = await getDb(env)
      .select({ name: schema.products.name })
      .from(schema.products)
      .where(eq(schema.products.id, productId));
    await tick();

    await patchProject(staff, project.id, { product_ids: [newProductId] });

    const [latest] = await history(staff, project.id);
    expect(change(latest, "products")).toEqual({
      field: "products",
      before: oldProduct?.name,
      after: "Produk Pengganti",
    });
    expect(latest?.changes.some((c) => c.field === "product_ids")).toBe(false);
  });

  it("funnel_status: perubahan manual tercatat before/after", async () => {
    const { staff, project } = await createOwnedProject();
    await tick();
    await patchProject(staff, project.id, { funnel_status: "commit" });

    const items = await history(staff, project.id);
    const entry = items.find((e) =>
      e.changes.some((c) => c.field === "funnel_status"),
    );
    expect(change(entry, "funnel_status")).toEqual({
      field: "funnel_status",
      before: "above_funnel",
      after: "commit",
    });
  });

  it("teks panjang dipotong dengan elipsis", async () => {
    const { staff, project } = await createOwnedProject();
    await tick();
    await patchProject(staff, project.id, { notes: "n".repeat(500) });
    const [latest] = await history(staff, project.id);
    const after = String(change(latest, "notes")?.after);
    expect(after.length).toBeLessThan(200);
    expect(after.endsWith("…")).toBe(true);
  });

  it("stage: tambah, ubah tanggal, hapus tercatat dengan label stage sebagai detail", async () => {
    const { staff, project } = await createOwnedProject();
    const day1 = jakartaOffset(-3);
    const day2 = jakartaOffset(-2);
    await tick();

    const added = await addStage(staff, project.id, {
      stage: "presentation",
      date: day1,
    });
    expect(added.status).toBe(201);
    await tick();
    const stageId = stageIdOf(
      await readDetail(staff, project.id),
      "presentation",
    );
    expect(
      (await patchStage(staff, project.id, stageId, { date: day2 })).status,
    ).toBe(200);
    await tick();
    expect((await deleteStage(staff, project.id, stageId)).status).toBe(200);

    const items = await history(staff, project.id);
    const stageEntries = items.filter((e) => e.kind.startsWith("stage_"));
    expect(stageEntries.map((e) => e.kind)).toEqual([
      "stage_removed",
      "stage_changed",
      "stage_added",
    ]);
    const label = stageEntries[2]?.detail;
    expect(label).toBeTruthy();
    expect(stageEntries.map((e) => e.detail)).toEqual([label, label, label]);
    expect(stageEntries[2]?.changes).toEqual([
      { field: "date", before: null, after: day1 },
    ]);
    expect(stageEntries[1]?.changes).toEqual([
      { field: "date", before: day1, after: day2 },
    ]);
    expect(stageEntries[0]?.changes).toEqual([
      { field: "date", before: day2, after: null },
    ]);
  });

  it("stage_changed muncul selama stage masih ada, dengan label stage", async () => {
    const { staff, project } = await createOwnedProject();
    const day1 = jakartaOffset(-3);
    const day2 = jakartaOffset(-2);
    await addStage(staff, project.id, { stage: "poc", date: day1 });
    await tick();
    const stageId = stageIdOf(await readDetail(staff, project.id), "poc");
    await patchStage(staff, project.id, stageId, { date: day2 });

    const [latest] = await history(staff, project.id);
    expect(latest?.kind).toBe("stage_changed");
    expect(latest?.detail).toBeTruthy();
    expect(latest?.changes).toEqual([
      { field: "date", before: day1, after: day2 },
    ]);
  });

  it("stage yang sudah dihapus tetap muncul lewat snapshot project_id", async () => {
    const { staff, project } = await createOwnedProject();
    await addStage(staff, project.id, {
      stage: "poc",
      date: jakartaOffset(-1),
    });
    const stageId = stageIdOf(await readDetail(staff, project.id), "poc");
    await deleteStage(staff, project.id, stageId);
    const kinds = (await history(staff, project.id)).map((e) => e.kind);
    expect(kinds).toContain("stage_added");
    expect(kinds).toContain("stage_removed");
  });

  it("stage project lain tidak ikut muncul", async () => {
    const { staff, project } = await createOwnedProject();
    const { project: other } = await createOwnedProject({ actor: staff });
    await addStage(staff, other.id, { stage: "poc", date: jakartaOffset(-1) });
    const kinds = (await history(staff, project.id)).map((e) => e.kind);
    expect(kinds.some((k) => k.startsWith("stage_"))).toBe(false);
  });

  it("PATCH tanpa perubahan nyata tidak menambah entri", async () => {
    const { staff, project } = await createOwnedProject({
      body: { notes: "Tetap" },
    });
    const before = await history(staff, project.id);
    await patchProject(staff, project.id, { notes: "Tetap" });
    expect(await history(staff, project.id)).toEqual(before);
  });

  it("entri dengan applied=false dilewati", async () => {
    const { staff, project } = await createOwnedProject();
    const before = await history(staff, project.id);
    await getDb(env)
      .insert(schema.auditLog)
      .values({
        id: crypto.randomUUID(),
        at: Date.now() + 1000,
        tenantId: null,
        actorPersonnelId: staff.actor.personnelId,
        entity: "project",
        entityId: project.id,
        action: "update",
        changesJson: JSON.stringify({
          division_joined: { tenant_id: "tnt_x" },
          applied: false,
        }),
        source: "manual",
      } as typeof schema.auditLog.$inferInsert);
    expect(await history(staff, project.id)).toEqual(before);
  });

  it("project yang sudah dihapus tidak lagi punya riwayat yang bisa dibuka (404)", async () => {
    const { staff, project } = await createOwnedProject();
    const del = await api("DELETE", `/projects/${project.id}`, {
      cookie: staff.cookie,
    });
    expect(del.status).toBeLessThan(300);
    const response = await api("GET", `/projects/${project.id}/history`, {
      cookie: staff.cookie,
    });
    expect(response.status).toBe(404);
  });

  it("tanpa login 401; project tidak ada 404; staff di luar jangkauan 404", async () => {
    const { project } = await createOwnedProject();
    expect((await api("GET", `/projects/${project.id}/history`)).status).toBe(
      401,
    );
    const stranger = await createTestActor({ role: "staff" });
    for (const id of [project.id, "prj_tidak_ada"]) {
      const response = await api("GET", `/projects/${id}/history`, {
        cookie: stranger.cookie,
      });
      expect(response.status).toBe(404);
    }
  });

  it("actor tim lain 404 dan tidak melihat riwayat B", async () => {
    const { a, b } = await buildTwoTenantFixture();
    for (const actor of [a.staff1, a.manager]) {
      const response = await api("GET", `/projects/${b.projectId}/history`, {
        cookie: actor.cookie,
      });
      expect(response.status).toBe(404);
    }
  });
});

describe("riwayat deal bersama", () => {
  async function makeSide(division: "tps" | "ps", productName: string) {
    const tenantId = await insertTenant({
      name: `Tim ${division} ${crypto.randomUUID().slice(0, 6)}`,
    });
    await getDb(env)
      .update(schema.tenants)
      .set({ division })
      .where(eq(schema.tenants.id, tenantId));
    const [tenant] = await getDb(env)
      .select({ name: schema.tenants.name })
      .from(schema.tenants)
      .where(eq(schema.tenants.id, tenantId));
    const owner = await createTestActor({
      role: "staff",
      memberships: [{ tenantId }],
    });
    const productId = await insertProduct({ tenantId, name: productName });
    await assignProducts(owner.actor.personnelId, [productId], tenantId);
    return { tenantId, tenantName: tenant?.name ?? "", owner, productId };
  }

  async function sharedDeal() {
    const tps = await makeSide("tps", "Fortinet");
    const ps = await makeSide("ps", "fortinet");
    const customerId = await createCustomerFor(
      tps.owner,
      `Customer ${crypto.randomUUID().slice(0, 8)}`,
    );
    const open = async (side: typeof tps) =>
      api("POST", "/projects", {
        cookie: side.owner.cookie,
        body: {
          customer_id: customerId,
          product_ids: [side.productId],
          sales_person_id: await createSalesFor(side.owner),
        },
      });
    const created = await open(tps);
    expect(created.status).toBe(201);
    const origin = await readJson<ProjectView>(created);
    await tick();
    expect((await open(ps)).status).toBe(200);
    await tick();
    return { tps, ps, projectId: origin.id };
  }

  it("join menampilkan satu entri division_joined bernama tim, walau audit ditulis per tenant", async () => {
    const { tps, ps, projectId } = await sharedDeal();

    const rows = await getDb(env)
      .select()
      .from(schema.auditLog)
      .where(eq(schema.auditLog.entityId, projectId));
    expect(
      rows.filter((r) => r.changesJson.includes("division_joined")).length,
    ).toBeGreaterThanOrEqual(2);

    for (const viewer of [tps.owner, ps.owner]) {
      const items = await history(viewer, projectId);
      const joined = items.filter((e) => e.kind === "division_joined");
      expect(joined).toHaveLength(1);
      expect(joined[0]?.detail).toBe(ps.tenantName);
      expect(joined[0]?.actor?.id).toBe(ps.owner.actor.personnelId);
      expect(items.map((e) => e.kind)).toEqual(["division_joined", "created"]);
    }
  });

  it("leave menampilkan satu entri division_left; salinan punya riwayat created sendiri", async () => {
    const { tps, ps, projectId } = await sharedDeal();
    const leave = await api("POST", `/projects/${projectId}/leave`, {
      cookie: ps.owner.cookie,
      body: { tenant_id: ps.tenantId },
    });
    expect(leave.status).toBe(201);
    const copy = await readJson<ProjectView>(leave);

    const items = await history(tps.owner, projectId);
    expect(items.map((e) => e.kind)).toEqual([
      "division_left",
      "division_joined",
      "created",
    ]);
    expect(items[0]?.detail).toBe(ps.tenantName);

    const copyItems = await history(ps.owner, copy.id);
    expect(copyItems).toHaveLength(1);
    expect(copyItems[0]?.kind).toBe("created");
    expect(copyItems[0]?.detail).toBe(
      "Dibuat saat tim keluar dari deal bersama",
    );
  });

  it("owner divisi yang bergabung bisa membaca riwayat; tim yang tidak ikut 404", async () => {
    const { ps, projectId } = await sharedDeal();
    expect((await history(ps.owner, projectId)).length).toBeGreaterThan(0);
    const outsider = await makeSide("ps", "lain");
    const response = await api("GET", `/projects/${projectId}/history`, {
      cookie: outsider.owner.cookie,
    });
    expect(response.status).toBe(404);
  });
});
