// Kolom deal ala sheet PS (jenis deal, target close, distributor, deal reg)
// dan tanggal Dropped: create/update, filter list, aging beku, lepas deal
// bersama, dan import.
import { env } from "cloudflare:workers";
import { eq } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import { columnForHeader } from "../../shared/project-import";
import type {
  ImportCommitResponse,
  ImportPreviewResponse,
  ProjectCreateResponse,
  ProjectListResponse,
  ProjectView,
} from "../../shared/types";
import { getDb, schema } from "../../worker/db/client";
import { api, type ErrorBody, readJson } from "../helpers/api";
import { createTestActor, type TestActor } from "../helpers/create-test-actor";
import {
  addStage,
  createCustomerFor,
  createOwnedProject,
  createSalesFor,
  jakartaOffset,
  jakartaToday,
  readDetail,
} from "../helpers/project-fixtures";
import {
  assignProducts,
  auditRowsFor,
  insertProduct,
} from "../helpers/seed-data";
import { insertTenant } from "../helpers/tenant-fixtures";
import { AUTH_WARMUP_TIMEOUT_MS, warmUpAuth } from "../helpers/warm-up-auth";

beforeAll(warmUpAuth, AUTH_WARMUP_TIMEOUT_MS);

async function patch(
  actor: TestActor,
  id: string,
  body: Record<string, unknown>,
): Promise<ProjectView> {
  const response = await api("PATCH", `/projects/${id}`, {
    cookie: actor.cookie,
    body,
  });
  expect(response.status).toBe(200);
  return readJson<ProjectView>(response);
}

async function setDroppedOn(id: string, date: string | null): Promise<void> {
  await getDb(env)
    .update(schema.projects)
    .set({ droppedOn: date })
    .where(eq(schema.projects.id, id));
}

async function listIds(actor: TestActor, query: string): Promise<string[]> {
  const response = await api("GET", `/projects?page_size=100&${query}`, {
    cookie: actor.cookie,
  });
  expect(response.status).toBe(200);
  return (await readJson<ProjectListResponse>(response)).items.map((p) => p.id);
}

describe("create dan detail", () => {
  it("menyimpan keempat field; string kosong distributor/deal reg jadi null", async () => {
    const { staff, project } = await createOwnedProject({
      body: {
        deal_type: "renewal",
        target_close_month: "2026-12",
        distributor: "  Tech Data  ",
        deal_reg: "DR-001",
      },
    });
    expect(project).toMatchObject({
      deal_type: "renewal",
      target_close_month: "2026-12",
      distributor: "Tech Data",
      deal_reg: "DR-001",
    });
    const detail = await readDetail(staff, project.id);
    expect(detail).toMatchObject({
      deal_type: "renewal",
      target_close_month: "2026-12",
      distributor: "Tech Data",
      deal_reg: "DR-001",
    });

    const empty = await createOwnedProject({
      body: { distributor: "", deal_reg: "   " },
    });
    expect(empty.project.distributor).toBeNull();
    expect(empty.project.deal_reg).toBeNull();
    expect(empty.project.deal_type).toBeNull();
    expect(empty.project.target_close_month).toBeNull();
  });

  it("target_close_month atau deal_type tidak valid -> 400", async () => {
    const staff = await createTestActor({ role: "staff" });
    const productId = await insertProduct();
    await assignProducts(staff.actor.personnelId, [productId]);
    const customerId = await createCustomerFor(staff, "Cust Invalid");
    const salesPersonId = await createSalesFor(staff);
    const base = {
      customer_id: customerId,
      product_ids: [productId],
      sales_person_id: salesPersonId,
    };

    for (const extra of [
      { target_close_month: "2026-13" },
      { target_close_month: "2026-1" },
      { deal_type: "upsell" },
      { distributor: "x".repeat(101) },
      { deal_reg: "x".repeat(61) },
    ]) {
      const response = await api("POST", "/projects", {
        cookie: staff.cookie,
        body: { ...base, ...extra },
      });
      expect(response.status, JSON.stringify(extra)).toBe(400);
      const body = await readJson<ErrorBody>(response);
      expect(body.error.fields).toBeTruthy();
    }
  });
});

describe("PATCH", () => {
  it("mengubah, mengosongkan dengan null, dan mencatat before/after di audit", async () => {
    const { staff, project } = await createOwnedProject();

    const updated = await patch(staff, project.id, {
      deal_type: "new",
      target_close_month: "2026-10",
      distributor: "Synnex Metrodata Indonesia",
      deal_reg: "DR-777",
    });
    expect(updated).toMatchObject({
      deal_type: "new",
      target_close_month: "2026-10",
      distributor: "Synnex Metrodata Indonesia",
      deal_reg: "DR-777",
    });
    const audit = (await auditRowsFor("project", project.id)).filter(
      (row) => row.action === "update",
    );
    expect(JSON.parse(audit[0]?.changesJson ?? "{}")).toEqual({
      before: {
        deal_type: null,
        target_close_month: null,
        distributor: null,
        deal_reg: null,
      },
      after: {
        deal_type: "new",
        target_close_month: "2026-10",
        distributor: "Synnex Metrodata Indonesia",
        deal_reg: "DR-777",
      },
    });

    const cleared = await patch(staff, project.id, {
      deal_type: null,
      target_close_month: null,
      distributor: null,
      deal_reg: null,
    });
    expect(cleared).toMatchObject({
      deal_type: null,
      target_close_month: null,
      distributor: null,
      deal_reg: null,
    });
    const audit2 = (await auditRowsFor("project", project.id)).filter(
      (row) => row.action === "update",
    );
    expect(audit2).toHaveLength(2);
    const lastChange = audit2
      .map((row) => JSON.parse(row.changesJson))
      .find((c) => c.before.deal_type === "new");
    expect(lastChange.after).toEqual({
      deal_type: null,
      target_close_month: null,
      distributor: null,
      deal_reg: null,
    });
  });

  it("string kosong di distributor menjadi null; nilai tidak valid -> 400", async () => {
    const { staff, project } = await createOwnedProject({
      body: { distributor: "Tech Data" },
    });
    const cleared = await patch(staff, project.id, { distributor: "" });
    expect(cleared.distributor).toBeNull();
    const bad = await api("PATCH", `/projects/${project.id}`, {
      cookie: staff.cookie,
      body: { target_close_month: "2026-00" },
    });
    expect(bad.status).toBe(400);
  });
});

describe("filter list", () => {
  it("deal_type=renewal hanya memuat deal renewal", async () => {
    const staff = await createTestActor({ role: "staff" });
    const productId = await insertProduct();
    await assignProducts(staff.actor.personnelId, [productId]);
    const customerId = await createCustomerFor(staff, "Cust Filter Type");
    const make = async (extra: Record<string, unknown>) => {
      const response = await api("POST", "/projects", {
        cookie: staff.cookie,
        body: {
          customer_id: customerId,
          product_ids: [productId],
          sales_person_id: await createSalesFor(staff),
          link: "new",
          ...extra,
        },
      });
      expect(response.status).toBe(201);
      return (await readJson<ProjectCreateResponse>(response)).id;
    };
    const renewal = await make({ deal_type: "renewal" });
    const fresh = await make({ deal_type: "new" });
    const none = await make({});

    const ids = await listIds(staff, "deal_type=renewal");
    expect(ids).toEqual([renewal]);
    expect(ids).not.toContain(fresh);
    expect(ids).not.toContain(none);

    const bad = await api("GET", "/projects?deal_type=upsell", {
      cookie: staff.cookie,
    });
    expect(bad.status).toBe(400);
  });

  it("target_quarter=2026-Q4 memuat 2026-10..12, tanpa 2026-09 dan 2027-01", async () => {
    const staff = await createTestActor({ role: "staff" });
    const productId = await insertProduct();
    await assignProducts(staff.actor.personnelId, [productId]);
    const customerId = await createCustomerFor(staff, "Cust Filter Q");
    const make = async (month: string | null) => {
      const response = await api("POST", "/projects", {
        cookie: staff.cookie,
        body: {
          customer_id: customerId,
          product_ids: [productId],
          sales_person_id: await createSalesFor(staff),
          link: "new",
          target_close_month: month,
        },
      });
      expect(response.status).toBe(201);
      return (await readJson<ProjectCreateResponse>(response)).id;
    };
    const inside = [
      await make("2026-10"),
      await make("2026-11"),
      await make("2026-12"),
    ];
    const outside = [
      await make("2026-09"),
      await make("2027-01"),
      await make(null),
    ];

    const ids = await listIds(staff, "target_quarter=2026-Q4");
    expect([...ids].sort()).toEqual([...inside].sort());
    for (const id of outside) expect(ids).not.toContain(id);

    const bad = await api("GET", "/projects?target_quarter=2026-Q5", {
      cookie: staff.cookie,
    });
    expect(bad.status).toBe(400);
  });

  it("shared=1 hanya memuat deal yang diikuti lebih dari satu divisi", async () => {
    const side = async (division: "tps" | "ps", productName: string) => {
      const tenantId = await insertTenant();
      await getDb(env)
        .update(schema.tenants)
        .set({ division })
        .where(eq(schema.tenants.id, tenantId));
      const owner = await createTestActor({
        role: "staff",
        memberships: [{ tenantId }],
      });
      const productId = await insertProduct({ tenantId, name: productName });
      await assignProducts(owner.actor.personnelId, [productId], tenantId);
      return { tenantId, owner, productId };
    };
    const tps = await side("tps", "Fortinet");
    const ps = await side("ps", "fortinet");
    const customerId = await createCustomerFor(tps.owner, "Cust Shared Filter");
    const create = async (s: typeof tps, extra: Record<string, unknown>) =>
      api("POST", "/projects", {
        cookie: s.owner.cookie,
        body: {
          customer_id: customerId,
          product_ids: [s.productId],
          sales_person_id: await createSalesFor(s.owner),
          ...extra,
        },
      });

    const sharedRes = await create(tps, {});
    const shared = await readJson<ProjectCreateResponse>(sharedRes);
    const joined = await create(ps, {});
    expect(joined.status).toBe(200);
    // Project TPS lain (produk sama tidak ada -> pakai link new) tetap satu divisi.
    const soloRes = await create(tps, { link: "new" });
    const solo = await readJson<ProjectCreateResponse>(soloRes);

    const ids = await listIds(tps.owner, "shared=1");
    expect(ids).toContain(shared.id);
    expect(ids).not.toContain(solo.id);

    const all = await listIds(tps.owner, "");
    expect(all).toContain(solo.id);

    const bad = await api("GET", "/projects?shared=2", {
      cookie: tps.owner.cookie,
    });
    expect(bad.status).toBe(400);
  });
});

describe("tanggal Dropped", () => {
  it("drop mengisi closed_on dengan hari ini; edit lain mempertahankan tanggal drop; reopen mengosongkannya", async () => {
    const { staff, project } = await createOwnedProject();
    await addStage(staff, project.id, {
      stage: "presentation",
      date: jakartaOffset(-30),
    });
    const open = await readDetail(staff, project.id);
    expect(open.closed_on).toBeNull();
    expect(open.aging_card).toBe(30);

    const dropped = await patch(staff, project.id, {
      funnel_status: "dropped",
    });
    expect(dropped.is_closed).toBe(true);
    expect(dropped.closed_on).toBe(jakartaToday());

    // Mundurkan tanggal drop (jam test tidak bisa digeser), lalu edit field lain.
    await setDroppedOn(project.id, jakartaOffset(-10));
    const edited = await patch(staff, project.id, { notes: "Catatan baru" });
    expect(edited.is_closed).toBe(true);
    expect(edited.closed_on).toBe(jakartaOffset(-10));
    const detail = await readDetail(staff, project.id);
    expect(detail.closed_on).toBe(jakartaOffset(-10));
    // Aging beku di tanggal drop, bukan bertambah sampai hari ini.
    expect(detail.aging_card).toBe(20);
    expect(detail.days_since_update).toBe(20);
    expect(detail.is_stale).toBe(false);

    // Mengirim status Dropped lagi tidak menggeser tanggal drop.
    const again = await patch(staff, project.id, { funnel_status: "dropped" });
    expect(again.closed_on).toBe(jakartaOffset(-10));

    const reopened = await patch(staff, project.id, {
      funnel_status: "in_funnel",
    });
    expect(reopened.is_closed).toBe(false);
    expect(reopened.closed_on).toBeNull();
    const reopenedDetail = await readDetail(staff, project.id);
    expect(reopenedDetail.aging_card).toBe(30);
  });

  it("drop saat create memakai hari ini; stage penutup mengalahkan tanggal drop", async () => {
    const { staff, project } = await createOwnedProject({
      body: { funnel_status: "dropped" },
    });
    expect(project.is_closed).toBe(true);
    expect(project.closed_on).toBe(jakartaToday());

    await setDroppedOn(project.id, jakartaOffset(-5));
    await addStage(staff, project.id, {
      stage: "close_lost",
      date: jakartaOffset(-2),
    });
    const detail = await readDetail(staff, project.id);
    expect(detail.closed_on).toBe(jakartaOffset(-2));
    const [row] = await getDb(env)
      .select({ droppedOn: schema.projects.droppedOn })
      .from(schema.projects)
      .where(eq(schema.projects.id, project.id));
    expect(row?.droppedOn).toBeNull();
  });
});

describe("melepas deal bersama membawa kolom baru", () => {
  async function sharedDeal(extra: Record<string, unknown>) {
    const mk = async (division: "tps" | "ps", name: string) => {
      const tenantId = await insertTenant();
      await getDb(env)
        .update(schema.tenants)
        .set({ division })
        .where(eq(schema.tenants.id, tenantId));
      const owner = await createTestActor({
        role: "staff",
        memberships: [{ tenantId }],
      });
      const productId = await insertProduct({ tenantId, name });
      await assignProducts(owner.actor.personnelId, [productId], tenantId);
      return { tenantId, owner, productId };
    };
    const tps = await mk("tps", "Fortinet");
    const ps = await mk("ps", "fortinet");
    const customerId = await createCustomerFor(tps.owner, "Cust Leave");
    const post = async (s: typeof tps, body: Record<string, unknown>) =>
      api("POST", "/projects", {
        cookie: s.owner.cookie,
        body: {
          customer_id: customerId,
          product_ids: [s.productId],
          sales_person_id: await createSalesFor(s.owner),
          ...body,
        },
      });
    const originRes = await post(tps, extra);
    expect(originRes.status).toBe(201);
    const origin = await readJson<ProjectCreateResponse>(originRes);
    expect((await post(ps, {})).status).toBe(200);
    return { tps, ps, origin };
  }

  const leave = (actor: TestActor, id: string, tenantId: string) =>
    api("POST", `/projects/${id}/leave`, {
      cookie: actor.cookie,
      body: { tenant_id: tenantId },
    });

  it("salinan membawa deal_type, target close, distributor, dan deal reg", async () => {
    const { ps, origin } = await sharedDeal({
      deal_type: "renewal",
      target_close_month: "2026-12",
      distributor: "Tech Data",
      deal_reg: "DR-9",
    });
    const response = await leave(ps.owner, origin.id, ps.tenantId);
    expect(response.status).toBe(201);
    const copy = await readJson<ProjectView>(response);
    expect(copy.id).not.toBe(origin.id);
    expect(copy).toMatchObject({
      deal_type: "renewal",
      target_close_month: "2026-12",
      distributor: "Tech Data",
      deal_reg: "DR-9",
    });
  });

  it("deal Dropped sudah tertutup, jadi tidak bisa dilepas (409)", async () => {
    // Cabang salinan Dropped di leaveSharedProject tidak terjangkau: guard
    // `isClosed` menolak lebih dulu.
    const { tps, ps, origin } = await sharedDeal({});
    await patch(tps.owner, origin.id, { funnel_status: "dropped" });
    const response = await leave(ps.owner, origin.id, ps.tenantId);
    expect(response.status).toBe(409);
  });
});

describe("import kolom deal", () => {
  type Setup = {
    staff: TestActor;
    productName: string;
    customerName: string;
    salesName: string;
  };

  async function setup(): Promise<Setup> {
    const staff = await createTestActor({ role: "staff" });
    const productName = `Prod ${crypto.randomUUID().slice(0, 8)}`;
    const productId = await insertProduct({ name: productName });
    await assignProducts(staff.actor.personnelId, [productId]);
    const customerName = `Cust ${crypto.randomUUID().slice(0, 8)}`;
    await createCustomerFor(staff, customerName);
    const salesId = await createSalesFor(staff);
    const [sales] = await getDb(env)
      .select({ name: schema.salesPeople.name })
      .from(schema.salesPeople)
      .where(eq(schema.salesPeople.id, salesId));
    return {
      staff,
      productName,
      customerName,
      salesName: sales?.name ?? "",
    };
  }

  const rowOf = (s: Setup, extra: Record<string, string> = {}) => ({
    customer: s.customerName,
    owner_email: s.staff.actor.email,
    products: s.productName,
    sales: s.salesName,
    deal_value: "1500000",
    deal_currency: "IDR",
    ...extra,
  });

  async function previewOf(
    s: Setup,
    rows: Record<string, string>[],
  ): Promise<ImportPreviewResponse> {
    const response = await api("POST", "/projects/import/preview", {
      cookie: s.staff.cookie,
      body: { rows },
    });
    expect(response.status).toBe(200);
    return readJson<ImportPreviewResponse>(response);
  }

  async function commitRow(
    s: Setup,
    action: "create" | "update",
    row: Record<string, string>,
  ): Promise<ImportCommitResponse> {
    const response = await api("POST", "/projects/import/commit", {
      cookie: s.staff.cookie,
      body: { rows: [{ index: 0, action, row }] },
    });
    expect(response.status).toBe(200);
    return readJson<ImportCommitResponse>(response);
  }

  it("judul kolom sheet PS dikenali lewat alias", () => {
    expect(columnForHeader("New/Renewal")).toBe("deal_type");
    expect(columnForHeader("Target Close Date")).toBe("target_close");
    expect(columnForHeader("Disty")).toBe("distributor");
    expect(columnForHeader("Deal reg")).toBe("deal_reg");
    expect(columnForHeader("Jenis deal")).toBe("deal_type");
  });

  it("DEC-Q4-FY26 -> 2026-12, Renewal -> renewal, Disty tersimpan", async () => {
    const s = await setup();
    const row = rowOf(s, {
      deal_type: "Renewal",
      target_close: "DEC-Q4-FY26",
      distributor: "Tech Data",
      deal_reg: "DR-55",
    });
    const result = await previewOf(s, [row]);
    expect(result.counts).toEqual({ new: 1, match: 0, error: 0 });

    const committed = await commitRow(s, "create", row);
    const id = committed.results[0]?.project_id as string;
    expect(id).toBeTruthy();
    const detail = await readDetail(s.staff, id);
    expect(detail).toMatchObject({
      deal_type: "renewal",
      target_close_month: "2026-12",
      distributor: "Tech Data",
      deal_reg: "DR-55",
    });
  });

  it.each([
    ["2026-12", "2026-12"],
    ["MAR-Q1FY26", "2026-03"],
    ["Dec 2026", "2026-12"],
    ["2026-12-31", "2026-12"],
  ])("target close %s dibaca sebagai %s", async (input, expected) => {
    const s = await setup();
    const row = rowOf(s, { target_close: input });
    const committed = await commitRow(s, "create", row);
    const id = committed.results[0]?.project_id as string;
    expect((await readDetail(s.staff, id)).target_close_month).toBe(expected);
  });

  it("nilai tidak valid menghasilkan error baris", async () => {
    const s = await setup();
    const result = await previewOf(s, [
      rowOf(s, { target_close: "Q5 2026" }),
      rowOf(s, { deal_type: "Upsell" }),
    ]);
    expect(result.counts.error).toBe(2);
    expect(result.rows[0]?.status).toBe("error");
    expect((result.rows[0]?.errors ?? []).join(" | ")).toContain(
      "Target close",
    );
    expect((result.rows[1]?.errors ?? []).join(" | ")).toContain("Jenis deal");
  });

  it("update pada baris match dengan kolom deal kosong tidak menimpa nilai tersimpan", async () => {
    const s = await setup();
    const created = await commitRow(
      s,
      "create",
      rowOf(s, {
        deal_type: "new",
        target_close: "2026-10",
        distributor: "Synnex Metrodata Indonesia",
        deal_reg: "DR-1",
      }),
    );
    const id = created.results[0]?.project_id as string;

    const blank = rowOf(s, {
      deal_type: "",
      target_close: "",
      distributor: "",
      deal_reg: "",
      notes: "Hanya catatan",
    });
    const result = await previewOf(s, [blank]);
    expect(result.rows[0]?.status).toBe("match");
    const updated = await commitRow(s, "update", blank);
    expect(updated.results[0]?.status).toBe("updated");
    expect(await readDetail(s.staff, id)).toMatchObject({
      notes: "Hanya catatan",
      deal_type: "new",
      target_close_month: "2026-10",
      distributor: "Synnex Metrodata Indonesia",
      deal_reg: "DR-1",
    });

    // Nilai baru di file menimpa nilai lama.
    await commitRow(s, "update", rowOf(s, { deal_type: "Renewal" }));
    expect((await readDetail(s.staff, id)).deal_type).toBe("renewal");
  });
});
