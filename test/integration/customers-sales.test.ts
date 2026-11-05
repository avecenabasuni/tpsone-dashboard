import { env } from "cloudflare:workers";
import { eq } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import type {
  CustomerView,
  FindOrCreateResult,
  ProjectView,
  SalesPersonView,
} from "../../shared/types";
import { getDb, schema } from "../../worker/db/client";
import { api, type ErrorBody, readJson } from "../helpers/api";
import { createTestActor, type TestActor } from "../helpers/create-test-actor";
import { createSalesFor } from "../helpers/project-fixtures";
import {
  allAuditRows,
  assignProducts,
  auditRowsFor,
  insertProduct,
} from "../helpers/seed-data";
import { AUTH_WARMUP_TIMEOUT_MS, warmUpAuth } from "../helpers/warm-up-auth";

beforeAll(warmUpAuth, AUTH_WARMUP_TIMEOUT_MS);

type CustomerResult = FindOrCreateResult<CustomerView>;
type SalesResult = FindOrCreateResult<SalesPersonView>;

function postCustomer(actor: TestActor, name: string) {
  return api("POST", "/customers", { cookie: actor.cookie, body: { name } });
}

function postSales(actor: TestActor, name: string, divisionId?: string) {
  return api("POST", "/sales-people", {
    cookie: actor.cookie,
    body: { name, division_id: divisionId },
  });
}

describe("customer find-or-create dan pencarian", () => {
  it("nama yang setara memakai customer yang sudah ada, tanpa duplikat", async () => {
    const staff = await createTestActor({ role: "staff" });

    const first = await postCustomer(staff, "PT. Bukit Asam Tbk");
    expect(first.status).toBe(201);
    const created = await readJson<CustomerResult>(first);
    expect(created).toMatchObject({
      created: true,
      item: { name: "PT. Bukit Asam Tbk", normalized_name: "bukit asam" },
    });

    const second = await postCustomer(staff, "bukit   asam");
    expect(second.status).toBe(200);
    const reused = await readJson<CustomerResult>(second);
    expect(reused.created).toBe(false);
    expect(reused.item.id).toBe(created.item.id);

    const rows = await getDb(env).select().from(schema.customers);
    expect(rows).toHaveLength(1);
    expect(await auditRowsFor("customer", created.item.id)).toHaveLength(1);
  });

  it("pencarian maksimal 20 hasil berdasarkan normalized_name", async () => {
    const staff = await createTestActor({ role: "staff" });
    for (let i = 0; i < 22; i++) {
      await postCustomer(staff, `Bank Mandiri Cabang ${i}`);
    }
    await postCustomer(staff, "Telkom");

    const list = await readJson<CustomerView[]>(
      await api("GET", "/customers?q=PT%20bank%20mandiri", {
        cookie: staff.cookie,
      }),
    );
    expect(list).toHaveLength(20);
    expect(list.every((c) => c.normalized_name.includes("bank mandiri"))).toBe(
      true,
    );

    const telkom = await readJson<CustomerView[]>(
      await api("GET", "/customers?q=telk", { cookie: staff.cookie }),
    );
    expect(telkom.map((c) => c.name)).toEqual(["Telkom"]);
  });

  it("nama yang hanya berisi PT/Tbk ditolak 400", async () => {
    const staff = await createTestActor({ role: "staff" });
    const response = await postCustomer(staff, "PT. Tbk.");
    expect(response.status).toBe(400);
  });
});

describe("sales find-or-create", () => {
  it("divisi wajib dipilih", async () => {
    const staff = await createTestActor({ role: "staff" });
    const response = await postSales(staff, "Tiffany");
    expect(response.status).toBe(400);
    expect((await readJson<ErrorBody>(response)).error.fields).toHaveProperty(
      "division_id",
    );
  });

  it("nama sama di divisi sama dipakai ulang, di divisi lain dibuat baru", async () => {
    const staff = await createTestActor({ role: "staff" });
    const ci = await readJson<SalesResult>(
      await postSales(staff, "Tiffany", "div_ci"),
    );
    const again = await postSales(staff, "  tiffany ", "div_ci");
    expect(again.status).toBe(200);
    expect((await readJson<SalesResult>(again)).item.id).toBe(ci.item.id);

    const eri = await postSales(staff, "Tiffany", "div_eri");
    expect(eri.status).toBe(201);
    expect((await readJson<SalesResult>(eri)).item.division.code).toBe("ERI");

    const filtered = await readJson<SalesPersonView[]>(
      await api("GET", "/sales-people?q=tif&division_id=div_ci", {
        cookie: staff.cookie,
      }),
    );
    expect(filtered.map((s) => s.division.code)).toEqual(["CI"]);
  });

  it("sales baru di divisi nonaktif ditolak 400", async () => {
    const staff = await createTestActor({ role: "staff" });
    await getDb(env)
      .update(schema.salesDivisions)
      .set({ active: false })
      .where(eq(schema.salesDivisions.id, "div_cme"));
    const response = await postSales(staff, "Andi", "div_cme");
    expect(response.status).toBe(400);
  });
});

describe("rename dan merge (admin)", () => {
  async function setup() {
    const admin = await createTestActor({ role: "staff", isAdmin: true });
    const staff = await createTestActor({ role: "staff" });
    const product = await insertProduct();
    await assignProducts(staff.actor.personnelId, [product]);
    return { admin, staff, product };
  }

  async function newProject(
    actor: TestActor,
    product: string,
    customerId: string,
    salesId?: string,
  ) {
    // Sales wajib sejak Task 6.6. Jika tidak diberikan, buat sales baru.
    const sales = salesId ?? (await createSalesFor(actor));
    return readJson<ProjectView>(
      await api("POST", "/projects", {
        cookie: actor.cookie,
        body: {
          customer_id: customerId,
          product_ids: [product],
          sales_person_id: sales,
        },
      }),
    );
  }

  it("non-admin tidak bisa rename atau merge (403)", async () => {
    const { staff } = await setup();
    const manager = await createTestActor({ role: "manager" });
    const a = (await readJson<CustomerResult>(await postCustomer(staff, "A")))
      .item;
    const b = (await readJson<CustomerResult>(await postCustomer(staff, "B")))
      .item;

    for (const actor of [staff, manager]) {
      const rename = await api("PATCH", `/customers/${a.id}`, {
        cookie: actor.cookie,
        body: { name: "A Baru" },
      });
      expect(rename.status).toBe(403);
      const merge = await api("POST", `/customers/${a.id}/merge`, {
        cookie: actor.cookie,
        body: { into_id: b.id },
      });
      expect(merge.status).toBe(403);
    }
  });

  it("rename memperbarui normalized_name; bentrok dibalas 409 dengan saran merge", async () => {
    const { admin } = await setup();
    const a = (
      await readJson<CustomerResult>(await postCustomer(admin, "Bukit Asam"))
    ).item;
    await postCustomer(admin, "Fastrata Buana");

    const ok = await api("PATCH", `/customers/${a.id}`, {
      cookie: admin.cookie,
      body: { name: "PT Bukit Asam Persero" },
    });
    expect(ok.status).toBe(200);
    expect(await readJson<CustomerView>(ok)).toMatchObject({
      name: "PT Bukit Asam Persero",
      normalized_name: "bukit asam persero",
    });

    const clash = await api("PATCH", `/customers/${a.id}`, {
      cookie: admin.cookie,
      body: { name: "fastrata buana" },
    });
    expect(clash.status).toBe(409);
    expect((await readJson<ErrorBody>(clash)).error.message).toContain("merge");
  });

  it("merge customer memindahkan semua project (termasuk yang terhapus), menghapus sumber, dan mencatat audit", async () => {
    const { admin, staff, product } = await setup();
    const source = (
      await readJson<CustomerResult>(await postCustomer(staff, "Bukit Asam"))
    ).item;
    const target = (
      await readJson<CustomerResult>(await postCustomer(staff, "Bukit Asam 2"))
    ).item;
    const p1 = await newProject(staff, product, source.id);
    const p2 = await newProject(staff, product, source.id);
    await api("DELETE", `/projects/${p2.id}`, { cookie: staff.cookie });

    const response = await api("POST", `/customers/${source.id}/merge`, {
      cookie: admin.cookie,
      body: { into_id: target.id },
    });
    expect(response.status).toBe(200);

    const db = getDb(env);
    const moved = await db
      .select({ customerId: schema.projects.customerId })
      .from(schema.projects);
    expect(moved.every((row) => row.customerId === target.id)).toBe(true);
    expect(
      await db.query.customers.findFirst({
        where: eq(schema.customers.id, source.id),
      }),
    ).toBeUndefined();

    const detail = await readJson<ProjectView>(
      await api("GET", `/projects/${p1.id}`, { cookie: staff.cookie }),
    );
    expect(detail.customer).toEqual({ id: target.id, name: "Bukit Asam 2" });

    const audit = await auditRowsFor("customer", source.id);
    const merge = audit.find((row) => row.action === "merge");
    expect(JSON.parse(merge?.changesJson ?? "{}")).toMatchObject({
      into_id: target.id,
      moved_projects: 2,
    });
  });

  it("merge ke diri sendiri ditolak 400 dan tujuan tidak ada dibalas 404", async () => {
    const { admin } = await setup();
    const a = (await readJson<CustomerResult>(await postCustomer(admin, "A")))
      .item;
    const auditBefore = (await allAuditRows()).length;

    const self = await api("POST", `/customers/${a.id}/merge`, {
      cookie: admin.cookie,
      body: { into_id: a.id },
    });
    expect(self.status).toBe(400);
    const missing = await api("POST", `/customers/${a.id}/merge`, {
      cookie: admin.cookie,
      body: { into_id: "tidak_ada" },
    });
    expect(missing.status).toBe(404);
    expect((await allAuditRows()).length).toBe(auditBefore);
  });

  it("merge sales memindahkan semua project; lintas divisi ditolak 400", async () => {
    const { admin, staff, product } = await setup();
    const customer = (
      await readJson<CustomerResult>(await postCustomer(staff, "Telkom"))
    ).item;
    const source = (
      await readJson<SalesResult>(await postSales(staff, "Tifany", "div_ci"))
    ).item;
    const target = (
      await readJson<SalesResult>(await postSales(staff, "Tiffany", "div_ci"))
    ).item;
    const otherDivision = (
      await readJson<SalesResult>(await postSales(staff, "Tiffany", "div_eri"))
    ).item;
    const project = await newProject(staff, product, customer.id, source.id);
    // Satu project terhapus tetap ikut dipindahkan dan dihitung.
    const deleted = await newProject(staff, product, customer.id, source.id);
    await api("DELETE", `/projects/${deleted.id}`, { cookie: staff.cookie });

    const cross = await api("POST", `/sales-people/${source.id}/merge`, {
      cookie: admin.cookie,
      body: { into_id: otherDivision.id },
    });
    expect(cross.status).toBe(400);

    const response = await api("POST", `/sales-people/${source.id}/merge`, {
      cookie: admin.cookie,
      body: { into_id: target.id },
    });
    expect(response.status).toBe(200);

    const detail = await readJson<ProjectView>(
      await api("GET", `/projects/${project.id}`, { cookie: staff.cookie }),
    );
    expect(detail.sales_person).toEqual({ id: target.id, name: "Tiffany" });
    expect(detail.sales_division?.code).toBe("CI");
    const audit = await auditRowsFor("sales_person", source.id);
    expect(audit.map((r) => r.action)).toContain("merge");
    const merge = audit.find((row) => row.action === "merge");
    expect(JSON.parse(merge?.changesJson ?? "{}")).toMatchObject({
      into_id: target.id,
      moved_projects: 2,
    });
  });

  it("rename sales bentrok di divisi yang sama dibalas 409", async () => {
    const { admin } = await setup();
    const a = (
      await readJson<SalesResult>(await postSales(admin, "Andi", "div_ci"))
    ).item;
    await postSales(admin, "Budi", "div_ci");
    await postSales(admin, "Citra", "div_eri");

    const clash = await api("PATCH", `/sales-people/${a.id}`, {
      cookie: admin.cookie,
      body: { name: "budi" },
    });
    expect(clash.status).toBe(409);

    const ok = await api("PATCH", `/sales-people/${a.id}`, {
      cookie: admin.cookie,
      body: { name: "Citra" },
    });
    expect(ok.status).toBe(200);
  });
});
