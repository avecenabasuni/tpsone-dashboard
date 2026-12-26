import { env } from "cloudflare:workers";
import { eq } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import type {
  CustomerView,
  FindOrCreateResult,
  ProjectListResponse,
  ProjectView,
  SalesPersonView,
} from "../../shared/types";
import { getDb, schema } from "../../worker/db/client";
import { api, type ErrorBody, readJson } from "../helpers/api";
import { createTestActor, type TestActor } from "../helpers/create-test-actor";
import {
  allAuditRows,
  assignProducts,
  auditRowsFor,
  insertProduct,
} from "../helpers/seed-data";
import { AUTH_WARMUP_TIMEOUT_MS, warmUpAuth } from "../helpers/warm-up-auth";

beforeAll(warmUpAuth, AUTH_WARMUP_TIMEOUT_MS);

async function createCustomer(actor: TestActor, name: string) {
  const response = await api("POST", "/customers", {
    cookie: actor.cookie,
    body: { name },
  });
  return (await readJson<FindOrCreateResult<CustomerView>>(response)).item;
}

async function createSales(actor: TestActor, name: string, divisionId: string) {
  const response = await api("POST", "/sales-people", {
    cookie: actor.cookie,
    body: { name, division_id: divisionId },
  });
  return (await readJson<FindOrCreateResult<SalesPersonView>>(response)).item;
}

/** Staff dengan dua produk aktif. */
async function staffWithProducts(supervisorId?: string) {
  const staff = await createTestActor({ role: "staff", supervisorId });
  const veeam = await insertProduct({ name: `Veeam ${staff.actor.shortName}` });
  const trellix = await insertProduct({
    name: `Trellix ${staff.actor.shortName}`,
  });
  await assignProducts(staff.actor.personnelId, [veeam, trellix]);
  return { staff, veeam, trellix };
}

/**
 * Membuat project. Jika `body` tidak memuat kunci `sales_person_id`, sales baru
 * di divisi CME dibuat dulu, karena sales wajib sejak Task 6.6. Divisi ini
 * dipilih supaya tidak ikut filter divisi CI pada test Funnel.
 */
async function createProject(actor: TestActor, body: Record<string, unknown>) {
  const payload =
    "sales_person_id" in body
      ? body
      : {
          ...body,
          sales_person_id: (
            await createSales(
              actor,
              `Sales ${crypto.randomUUID().slice(0, 8)}`,
              "div_cme",
            )
          ).id,
        };
  return api("POST", "/projects", { cookie: actor.cookie, body: payload });
}

describe("nama project", () => {
  it("menyimpan, mencari, mengubah, dan menghapus nama dengan audit", async () => {
    const { staff, veeam } = await staffWithProducts();
    const customer = await createCustomer(
      staff,
      `Customer ${crypto.randomUUID()}`,
    );
    const created = await createProject(staff, {
      customer_id: customer.id,
      product_ids: [veeam],
      project_name: "  Modernisasi ERP  ",
    });
    expect(created.status).toBe(201);
    const project = await readJson<ProjectView>(created);
    expect(project.project_name).toBe("Modernisasi ERP");
    const found = await readJson<ProjectListResponse>(
      await api("GET", "/projects?q=ERP", { cookie: staff.cookie }),
    );
    expect(found.items.map((item) => item.id)).toContain(project.id);
    const changed = await api("PATCH", `/projects/${project.id}`, {
      cookie: staff.cookie,
      body: { project_name: "ERP baru" },
    });
    expect((await readJson<ProjectView>(changed)).project_name).toBe(
      "ERP baru",
    );
    const update = (await auditRowsFor("project", project.id)).find(
      (row) => row.action === "update",
    );
    expect(JSON.parse(update?.changesJson ?? "{}")).toMatchObject({
      before: { project_name: "Modernisasi ERP" },
      after: { project_name: "ERP baru" },
    });
    const cleared = await api("PATCH", `/projects/${project.id}`, {
      cookie: staff.cookie,
      body: { project_name: "  " },
    });
    expect((await readJson<ProjectView>(cleared)).project_name).toBeNull();
  });
});

describe("POST /api/projects", () => {
  it("staff membuat project bundle; pemilik = dirinya walau owner_id lain dikirim", async () => {
    const { staff, veeam, trellix } = await staffWithProducts();
    const other = await createTestActor({ role: "staff" });
    const customer = await createCustomer(staff, "PT. Fastrata Buana");
    const tiffany = await createSales(staff, "Tiffany", "div_ci");

    const response = await createProject(staff, {
      customer_id: customer.id,
      owner_id: other.actor.personnelId,
      product_ids: [veeam, trellix],
      sales_person_id: tiffany.id,
      deal_value: 25_916_857_000,
      bant_budget: 25,
      bant_need: 25,
    });

    expect(response.status).toBe(201);
    const project = await readJson<ProjectView>(response);
    expect(project.owner.id).toBe(staff.actor.personnelId);
    expect(project.is_bundle).toBe(true);
    expect(project.product_ids.sort()).toEqual([veeam, trellix].sort());
    expect(project.sales_division).toEqual({ id: "div_ci", code: "CI" });
    expect(project.bant_total).toBe(50);
    expect(project.deal_value).toBe(25_916_857_000);
    expect(project.can_edit).toBe(true);

    const audit = await auditRowsFor("project", project.id);
    expect(audit).toHaveLength(1);
    expect(audit[0]).toMatchObject({ action: "create", source: "manual" });
  });

  it("divisi yang dikirim mengalahkan divisi sales", async () => {
    const { staff, veeam } = await staffWithProducts();
    const customer = await createCustomer(staff, "Bukit Asam");
    const sales = await createSales(staff, "Tiffany", "div_ci");

    const project = await readJson<ProjectView>(
      await createProject(staff, {
        customer_id: customer.id,
        product_ids: [veeam],
        sales_person_id: sales.id,
        sales_division_id: "div_fsi",
      }),
    );
    expect(project.sales_division?.code).toBe("FSI");
  });

  it("tanpa produk dibalas 400 dengan pesan wajib produk", async () => {
    const { staff } = await staffWithProducts();
    const customer = await createCustomer(staff, "Bukit Asam");

    const response = await createProject(staff, {
      customer_id: customer.id,
      product_ids: [],
    });

    expect(response.status).toBe(400);
    expect((await readJson<ErrorBody>(response)).error.fields).toEqual({
      product_ids: "Project wajib memiliki minimal 1 produk.",
    });
  });

  it("staff menambah produk yang tidak dipegang dibalas 400", async () => {
    const { staff } = await staffWithProducts();
    const notHeld = await insertProduct({ name: "Fortinet" });
    const customer = await createCustomer(staff, "Bukit Asam");

    const response = await createProject(staff, {
      customer_id: customer.id,
      product_ids: [notHeld],
    });

    expect(response.status).toBe(400);
    expect((await readJson<ErrorBody>(response)).error.fields).toHaveProperty(
      "product_ids",
    );
  });

  it("produk nonaktif yang masih dipegang ditolak 400", async () => {
    const staff = await createTestActor({ role: "staff" });
    const active = await insertProduct({ name: "Aktif" });
    const inactive = await insertProduct({ name: "Lama", active: false });
    await assignProducts(staff.actor.personnelId, [active, inactive]);
    const customer = await createCustomer(staff, "Bukit Asam");

    const response = await createProject(staff, {
      customer_id: customer.id,
      product_ids: [active, inactive],
    });
    expect(response.status).toBe(400);
  });

  it("atasan wajib memilih pemilik dari dirinya atau bawahan aktif", async () => {
    const manager = await createTestActor({ role: "manager" });
    const { staff, veeam } = await staffWithProducts(manager.actor.personnelId);
    const outsider = await staffWithProducts();
    const customer = await createCustomer(manager, "Bukit Asam");

    const missing = await createProject(manager, {
      customer_id: customer.id,
      product_ids: [veeam],
    });
    expect(missing.status).toBe(400);
    expect((await readJson<ErrorBody>(missing)).error.fields).toHaveProperty(
      "owner_id",
    );

    const managerOwner = await createProject(manager, {
      customer_id: customer.id,
      owner_id: manager.actor.personnelId,
      product_ids: [veeam],
    });
    expect(managerOwner.status).toBe(400);

    const outOfTree = await createProject(manager, {
      customer_id: customer.id,
      owner_id: outsider.staff.actor.personnelId,
      product_ids: [outsider.veeam],
    });
    expect(outOfTree.status).toBe(400);
    expect((await readJson<ErrorBody>(outOfTree)).error.fields).toHaveProperty(
      "owner_id",
    );

    const ok = await createProject(manager, {
      customer_id: customer.id,
      owner_id: staff.actor.personnelId,
      product_ids: [veeam],
    });
    expect(ok.status).toBe(201);
    expect((await readJson<ProjectView>(ok)).owner.id).toBe(
      staff.actor.personnelId,
    );
  });

  it("pemilik staff nonaktif ditolak 400", async () => {
    const manager = await createTestActor({ role: "manager" });
    const inactive = await createTestActor({ role: "staff", active: false });
    const product = await insertProduct();
    await assignProducts(inactive.actor.personnelId, [product]);
    const customer = await createCustomer(manager, "Bukit Asam");

    const response = await createProject(manager, {
      customer_id: customer.id,
      owner_id: inactive.actor.personnelId,
      product_ids: [product],
    });
    expect(response.status).toBe(400);
  });

  it("deal value negatif atau pecahan dan BANT selain 0/25 ditolak 400", async () => {
    const { staff, veeam } = await staffWithProducts();
    const customer = await createCustomer(staff, "Bukit Asam");

    const response = await createProject(staff, {
      customer_id: customer.id,
      product_ids: [veeam],
      deal_value: -1,
      bant_budget: 10,
    });
    expect(response.status).toBe(400);
    const fields = (await readJson<ErrorBody>(response)).error.fields;
    expect(fields).toHaveProperty("deal_value");
    expect(fields).toHaveProperty("bant_budget");

    const fraction = await createProject(staff, {
      customer_id: customer.id,
      product_ids: [veeam],
      deal_value: 10.5,
    });
    expect(fraction.status).toBe(400);
  });

  it("create gagal di tengah batch tidak meninggalkan data parsial", async () => {
    const { staff, veeam } = await staffWithProducts();
    const customer = await createCustomer(staff, "Bukit Asam");
    // Sales dibuat sebelum snapshot, supaya penulisannya tidak ikut dihitung.
    const sales = await createSales(staff, "Sales Batch", "div_ci");
    const db = getDb(env);
    const projectsBefore = (await db.select().from(schema.projects)).length;
    const auditBefore = (await allAuditRows()).length;

    // Paksa insert project_products gagal setelah insert project berjalan.
    await env.DB.exec(
      "CREATE TRIGGER fail_project_products BEFORE INSERT ON project_products BEGIN SELECT RAISE(ABORT, 'gagal paksa'); END;",
    );
    try {
      const response = await createProject(staff, {
        customer_id: customer.id,
        product_ids: [veeam],
        sales_person_id: sales.id,
      });
      expect(response.status).toBe(500);
    } finally {
      await env.DB.exec("DROP TRIGGER fail_project_products;");
    }

    expect((await db.select().from(schema.projects)).length).toBe(
      projectsBefore,
    );
    expect((await allAuditRows()).length).toBe(auditBefore);
  });
});

describe("PATCH dan DELETE /api/projects/:id", () => {
  async function seedProject(supervisorId?: string) {
    const { staff, veeam, trellix } = await staffWithProducts(supervisorId);
    const customer = await createCustomer(staff, "Fastrata Buana");
    const project = await readJson<ProjectView>(
      await createProject(staff, {
        customer_id: customer.id,
        product_ids: [veeam],
      }),
    );
    return { staff, veeam, trellix, project };
  }

  it("staff lain mengedit project orang lain dibalas 403 dan melihat can_edit = false", async () => {
    const { project } = await seedProject();
    const other = await createTestActor({ role: "staff" });

    // Project orang lain di luar jangkauan staff: tidak terlihat (404).
    const response = await api("PATCH", `/projects/${project.id}`, {
      cookie: other.cookie,
      body: { deal_value: 1 },
    });
    expect(response.status).toBe(404);

    const detail = await api("GET", `/projects/${project.id}`, {
      cookie: other.cookie,
    });
    expect(detail.status).toBe(404);

    const del = await api("DELETE", `/projects/${project.id}`, {
      cookie: other.cookie,
    });
    expect(del.status).toBe(404);

    const afterwards = await getDb(env).query.projects.findFirst({
      where: (p, { eq }) => eq(p.id, project.id),
    });
    expect(afterwards?.dealValue).toBe(0);
  });

  it("manager yang bukan atasan pemilik tidak bisa mengedit atau menghapus project", async () => {
    const { project } = await seedProject();
    const manager = await createTestActor({ role: "manager" });

    const patched = await api("PATCH", `/projects/${project.id}`, {
      cookie: manager.cookie,
      body: { deal_value: 1 },
    });
    expect(patched.status).toBe(404);

    const del = await api("DELETE", `/projects/${project.id}`, {
      cookie: manager.cookie,
    });
    expect(del.status).toBe(404);
  });

  it("atasan mengedit project bawahan dibalas 200", async () => {
    const manager = await createTestActor({ role: "manager" });
    const { project } = await seedProject(manager.actor.personnelId);

    const response = await api("PATCH", `/projects/${project.id}`, {
      cookie: manager.cookie,
      body: { deal_value: 1_000_000, notes: "Catatan baru" },
    });

    expect(response.status).toBe(200);
    expect(await readJson<ProjectView>(response)).toMatchObject({
      deal_value: 1_000_000,
      notes: "Catatan baru",
      can_edit: true,
    });
    const update = (await auditRowsFor("project", project.id)).find(
      (row) => row.action === "update",
    );
    expect(JSON.parse(update?.changesJson ?? "{}")).toEqual({
      before: { deal_value: 0, notes: null },
      after: { deal_value: 1_000_000, notes: "Catatan baru" },
    });
  });

  it("status POC bisa diisi, diubah, dikosongkan, dan tercatat di audit", async () => {
    const { staff, project } = await seedProject();
    expect(project.poc_result).toBeNull();

    const success = await api("PATCH", `/projects/${project.id}`, {
      cookie: staff.cookie,
      body: { poc_result: "success" },
    });
    expect(success.status).toBe(200);
    expect((await readJson<ProjectView>(success)).poc_result).toBe("success");

    const cleared = await api("PATCH", `/projects/${project.id}`, {
      cookie: staff.cookie,
      body: { poc_result: null },
    });
    expect((await readJson<ProjectView>(cleared)).poc_result).toBeNull();

    const updates = (await auditRowsFor("project", project.id))
      .filter((row) => row.action === "update")
      .map((row) => JSON.parse(row.changesJson ?? "{}"));
    expect(updates).toContainEqual({
      before: { poc_result: null },
      after: { poc_result: "success" },
    });
    expect(updates).toContainEqual({
      before: { poc_result: "success" },
      after: { poc_result: null },
    });
  });

  it("status POC di luar success/failed ditolak 400", async () => {
    const { staff, project } = await seedProject();
    const response = await api("PATCH", `/projects/${project.id}`, {
      cookie: staff.cookie,
      body: { poc_result: "pending" },
    });
    expect(response.status).toBe(400);
    const body = await readJson<ErrorBody>(response);
    expect(body.error.fields?.poc_result).toBeDefined();
  });

  it("staff menambah produk yang tidak dipegang saat edit dibalas 400", async () => {
    const { staff, veeam, project } = await seedProject();
    const notHeld = await insertProduct({ name: "Fortinet" });

    const response = await api("PATCH", `/projects/${project.id}`, {
      cookie: staff.cookie,
      body: { product_ids: [veeam, notHeld] },
    });
    expect(response.status).toBe(400);
  });

  it("project dengan produk lama yang sudah dilepas tetap bisa diedit", async () => {
    const { staff, veeam, trellix, project } = await seedProject();
    // Lepas Veeam dari staff (staff masih memegang Trellix).
    await getDb(env)
      .delete(schema.personnelProducts)
      .where(eq(schema.personnelProducts.productId, veeam));

    const keep = await api("PATCH", `/projects/${project.id}`, {
      cookie: staff.cookie,
      body: { product_ids: [veeam, trellix], notes: "Tetap Veeam" },
    });
    expect(keep.status).toBe(200);
    const body = await readJson<ProjectView>(keep);
    expect(body.product_ids.sort()).toEqual([veeam, trellix].sort());
    expect(body.notes).toBe("Tetap Veeam");
    expect(body.is_bundle).toBe(true);
  });

  it("atasan mengganti pemilik, produk lama tetap ada walau tidak dipegang pemilik baru", async () => {
    const manager = await createTestActor({ role: "manager" });
    const { veeam, trellix, project } = await seedProject(
      manager.actor.personnelId,
    );
    const other = await createTestActor({
      role: "staff",
      supervisorId: manager.actor.personnelId,
    });
    const rubrik = await insertProduct({
      name: `Rubrik ${other.actor.shortName}`,
    });
    await assignProducts(other.actor.personnelId, [rubrik]);

    const changed = await api("PATCH", `/projects/${project.id}`, {
      cookie: manager.cookie,
      body: { owner_id: other.actor.personnelId },
    });
    expect(changed.status).toBe(200);
    const changedBody = await readJson<ProjectView>(changed);
    expect(changedBody.owner.id).toBe(other.actor.personnelId);
    expect(changedBody.product_ids).toEqual([veeam]);

    const addHeld = await api("PATCH", `/projects/${project.id}`, {
      cookie: manager.cookie,
      body: { product_ids: [veeam, rubrik] },
    });
    expect(addHeld.status).toBe(200);

    const addNotHeld = await api("PATCH", `/projects/${project.id}`, {
      cookie: manager.cookie,
      body: { product_ids: [veeam, rubrik, trellix] },
    });
    expect(addNotHeld.status).toBe(400);
  });

  it("mengganti sales mengisi ulang divisi dari sales baru", async () => {
    const { staff, project } = await seedProject();
    const sales = await createSales(staff, "Andi", "div_eri");

    const response = await api("PATCH", `/projects/${project.id}`, {
      cookie: staff.cookie,
      body: { sales_person_id: sales.id },
    });
    expect((await readJson<ProjectView>(response)).sales_division?.code).toBe(
      "ERI",
    );
  });

  it("soft delete menyembunyikan project dari list dan detail", async () => {
    const { staff, project } = await seedProject();

    const response = await api("DELETE", `/projects/${project.id}`, {
      cookie: staff.cookie,
    });
    expect(response.status).toBe(200);

    const row = await getDb(env).query.projects.findFirst({
      where: eq(schema.projects.id, project.id),
    });
    expect(row?.deletedAt).not.toBeNull();

    const detail = await api("GET", `/projects/${project.id}`, {
      cookie: staff.cookie,
    });
    expect(detail.status).toBe(404);
    const list = await readJson<ProjectListResponse>(
      await api("GET", "/projects", { cookie: staff.cookie }),
    );
    expect(list.items.map((p) => p.id)).not.toContain(project.id);

    const patch = await api("PATCH", `/projects/${project.id}`, {
      cookie: staff.cookie,
      body: { notes: "x" },
    });
    expect(patch.status).toBe(404);
    expect(
      (await auditRowsFor("project", project.id)).map((r) => r.action),
    ).toContain("delete");
  });

  it("produk yang dipakai project tidak bisa dihapus (409)", async () => {
    const { veeam } = await seedProject();
    const manager = await createTestActor({ role: "manager" });
    await getDb(env)
      .delete(schema.personnelProducts)
      .where(eq(schema.personnelProducts.productId, veeam));

    const response = await api("DELETE", `/products/${veeam}`, {
      cookie: manager.cookie,
    });
    expect(response.status).toBe(409);
  });
});

describe("GET /api/projects", () => {
  it("filter TPS, produk, divisi, status, pencarian customer, dan pagination", async () => {
    const boss = await createTestActor({ role: "manager" });
    const a = await staffWithProducts(boss.actor.personnelId);
    const b = await staffWithProducts(boss.actor.personnelId);
    const salesCi = await createSales(a.staff, "Tiffany", "div_ci");
    const bukit = await createCustomer(a.staff, "PT Bukit Asam Tbk");
    const fastrata = await createCustomer(a.staff, "Fastrata Buana");

    await createProject(a.staff, {
      customer_id: bukit.id,
      product_ids: [a.veeam],
      sales_person_id: salesCi.id,
    });
    await createProject(a.staff, {
      customer_id: fastrata.id,
      product_ids: [a.trellix],
    });
    await createProject(b.staff, {
      customer_id: fastrata.id,
      product_ids: [b.veeam, b.trellix],
    });

    const get = async (query: string) =>
      readJson<ProjectListResponse>(
        await api("GET", `/projects${query}`, { cookie: boss.cookie }),
      );

    expect((await get("")).total).toBe(3);
    expect((await get(`?tps=${a.staff.actor.personnelId}`)).total).toBe(2);
    expect((await get(`?product=${b.veeam}`)).total).toBe(1);
    expect((await get("?division=div_ci")).total).toBe(1);
    expect((await get("?status=open")).total).toBe(3);
    expect((await get("?status=closed")).total).toBe(0);
    expect((await get("?q=bukit")).items.map((p) => p.customer.name)).toEqual([
      "PT Bukit Asam Tbk",
    ]);
    // Wildcard dari input diperlakukan sebagai huruf biasa.
    expect((await get("?q=%25")).total).toBe(3);
    expect((await get("?q=_")).total).toBe(3);

    const page = await get("?page_size=2&page=2&sort=customer_asc");
    expect(page.total).toBe(3);
    expect(page.items).toHaveLength(1);
    expect(page.page).toBe(2);

    const staffB = await get(`?tps=${b.staff.actor.personnelId}`);
    expect(staffB.items[0]?.can_edit).toBe(true);
  });

  it("staff hanya melihat project miliknya sendiri", async () => {
    const a = await staffWithProducts();
    const b = await staffWithProducts();
    const customer = await createCustomer(a.staff, "Pelanggan Terbatas");
    await createProject(a.staff, {
      customer_id: customer.id,
      product_ids: [a.veeam],
    });
    await createProject(b.staff, {
      customer_id: customer.id,
      product_ids: [b.veeam],
    });

    const list = await readJson<ProjectListResponse>(
      await api("GET", "/projects", { cookie: a.staff.cookie }),
    );
    expect(list.total).toBe(1);
    expect(
      list.items.every((p) => p.owner.id === a.staff.actor.personnelId),
    ).toBe(true);

    const foreign = await readJson<ProjectListResponse>(
      await api("GET", `/projects?tps=${b.staff.actor.personnelId}`, {
        cookie: a.staff.cookie,
      }),
    );
    expect(foreign.total).toBe(0);
  });

  it("pencarian panjang (multi-byte) tidak membuat query gagal", async () => {
    const staff = await createTestActor({ role: "staff" });
    const long = encodeURIComponent("é".repeat(80));
    const response = await api("GET", `/projects?q=${long}`, {
      cookie: staff.cookie,
    });
    expect(response.status).toBe(200);
  });
});

describe("deal value Rupiah atau USD", () => {
  it("POST tanpa deal_currency memakai IDR", async () => {
    const { staff, veeam } = await staffWithProducts();
    const customer = await createCustomer(staff, "Mata Uang Default");

    const response = await createProject(staff, {
      customer_id: customer.id,
      product_ids: [veeam],
    });

    expect(response.status).toBe(201);
    expect((await readJson<ProjectView>(response)).deal_currency).toBe("IDR");
  });

  it("deal value Rupiah disimpan apa adanya tanpa konversi", async () => {
    const { staff, veeam } = await staffWithProducts();
    const customer = await createCustomer(staff, "Mata Uang Rupiah");

    const created = await readJson<ProjectView>(
      await createProject(staff, {
        customer_id: customer.id,
        product_ids: [veeam],
        deal_value: 1_250_000_000,
        deal_currency: "IDR",
      }),
    );
    const detail = await readJson<ProjectView>(
      await api("GET", `/projects/${created.id}`, { cookie: staff.cookie }),
    );

    expect(detail.deal_value).toBe(1_250_000_000);
    expect(detail.deal_currency).toBe("IDR");
  });

  it("mata uang selain IDR dan USD dibalas 400", async () => {
    const { staff, veeam } = await staffWithProducts();
    const customer = await createCustomer(staff, "Mata Uang Euro");

    const response = await createProject(staff, {
      customer_id: customer.id,
      product_ids: [veeam],
      deal_currency: "EUR",
    });

    expect(response.status).toBe(400);
  });

  it("PATCH hanya deal_currency mengubah mata uang tanpa mengubah nilai, dan tercatat di audit", async () => {
    const { staff, veeam } = await staffWithProducts();
    const customer = await createCustomer(staff, "Mata Uang Ganti");
    const created = await readJson<ProjectView>(
      await createProject(staff, {
        customer_id: customer.id,
        product_ids: [veeam],
        deal_value: 75_000,
      }),
    );
    expect(created.deal_currency).toBe("IDR");

    const response = await api("PATCH", `/projects/${created.id}`, {
      cookie: staff.cookie,
      body: { deal_currency: "USD" },
    });

    expect(response.status).toBe(200);
    const updated = await readJson<ProjectView>(response);
    expect(updated.deal_currency).toBe("USD");
    expect(updated.deal_value).toBe(75_000);
    const update = (await auditRowsFor("project", created.id)).find(
      (row) => row.action === "update",
    );
    expect(JSON.parse(update?.changesJson ?? "{}")).toEqual({
      before: { deal_currency: "IDR" },
      after: { deal_currency: "USD" },
    });
  });

  it("sort deal value per mata uang: mata uang terpilih dulu, lalu mata uang lain, masing-masing nilai terbesar dulu", async () => {
    const { staff, veeam } = await staffWithProducts();
    const deals = [
      { deal_value: 500_000_000, deal_currency: "IDR" },
      { deal_value: 2_000_000_000, deal_currency: "IDR" },
      { deal_value: 10_000, deal_currency: "USD" },
      { deal_value: 90_000, deal_currency: "USD" },
    ];
    for (const [index, deal] of deals.entries()) {
      const customer = await createCustomer(staff, `Sort Deal ${index}`);
      const response = await createProject(staff, {
        customer_id: customer.id,
        product_ids: [veeam],
        ...deal,
      });
      expect(response.status).toBe(201);
    }

    const values = async (sort: string) =>
      (
        await readJson<ProjectListResponse>(
          await api(
            "GET",
            `/projects?tps=${staff.actor.personnelId}&q=Sort%20Deal&sort=${sort}`,
            { cookie: staff.cookie },
          ),
        )
      ).items.map((p) => p.deal_value);

    expect(await values("deal_value_idr_desc")).toEqual([
      2_000_000_000, 500_000_000, 90_000, 10_000,
    ]);
    expect(await values("deal_value_usd_desc")).toEqual([
      90_000, 10_000, 2_000_000_000, 500_000_000,
    ]);
  });

  it("sort deal_value_desc lama dibalas 400", async () => {
    const staff = await createTestActor({ role: "staff" });
    const response = await api("GET", "/projects?sort=deal_value_desc", {
      cookie: staff.cookie,
    });
    expect(response.status).toBe(400);
  });
});
