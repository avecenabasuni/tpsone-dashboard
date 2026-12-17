// POST /api/projects/bulk: ubah beberapa deal sekaligus lewat updateProject.
import { beforeAll, describe, expect, it } from "vitest";
import type {
  BulkResultItem,
  ProjectListResponse,
  ProjectView,
} from "../../shared/types";
import { api, type ErrorBody, readJson } from "../helpers/api";
import { createTestActor, type TestActor } from "../helpers/create-test-actor";
import {
  addStage,
  createCustomerFor,
  createOwnedProject,
  createSalesFor,
  jakartaToday,
  readDetail,
} from "../helpers/project-fixtures";
import {
  assignProducts,
  auditRowsFor,
  insertProduct,
} from "../helpers/seed-data";
import { AUTH_WARMUP_TIMEOUT_MS, warmUpAuth } from "../helpers/warm-up-auth";

beforeAll(warmUpAuth, AUTH_WARMUP_TIMEOUT_MS);

type BulkResponse = { items: BulkResultItem[] };

function bulk(actor: TestActor | undefined, body: unknown) {
  return api("POST", "/projects/bulk", { cookie: actor?.cookie, body });
}

async function bulkOk(
  actor: TestActor,
  ids: string[],
  patch: Record<string, unknown>,
): Promise<BulkResponse> {
  const res = await bulk(actor, { ids, patch });
  expect(res.status).toBe(200);
  return readJson<BulkResponse>(res);
}

/** Project tambahan milik staff yang sama. */
async function extraProject(staff: TestActor): Promise<ProjectView> {
  const productId = await insertProduct();
  await assignProducts(staff.actor.personnelId, [productId]);
  const res = await api("POST", "/projects", {
    cookie: staff.cookie,
    body: {
      customer_id: await createCustomerFor(
        staff,
        `Cust ${crypto.randomUUID().slice(0, 8)}`,
      ),
      product_ids: [productId],
      sales_person_id: await createSalesFor(staff),
    },
  });
  expect(res.status).toBe(201);
  return readJson<ProjectView>(res);
}

async function twoProjects() {
  const { staff, project } = await createOwnedProject();
  const second = await extraProject(staff);
  return { staff, a: project, b: second };
}

describe("ubah status", () => {
  it("status in_funnel/commit diterapkan ke semua deal", async () => {
    const { staff, a, b } = await twoProjects();
    const result = await bulkOk(staff, [a.id, b.id], {
      funnel_status: "commit",
    });
    expect(result.items).toEqual([
      { id: a.id, ok: true, error: null },
      { id: b.id, ok: true, error: null },
    ]);
    for (const id of [a.id, b.id]) {
      expect((await readDetail(staff, id)).funnel_status).toBe("commit");
    }
  });

  it("dropped menutup deal dan mengisi closed_on, sama dengan PATCH tunggal", async () => {
    const { staff, a, b } = await twoProjects();
    const single = await api("PATCH", `/projects/${b.id}`, {
      cookie: staff.cookie,
      body: { funnel_status: "dropped" },
    });
    const singleView = await readJson<ProjectView>(single);

    await bulkOk(staff, [a.id], { funnel_status: "dropped" });
    const detail = await readDetail(staff, a.id);
    expect(detail.funnel_status).toBe("dropped");
    expect(detail.is_closed).toBe(true);
    expect(detail.closed_on).toBe(jakartaToday());
    expect(detail.is_closed).toBe(singleView.is_closed);
    expect(detail.closed_on).toBe(singleView.closed_on);
  });

  it("won menambah stage penutup close_won, sama dengan PATCH tunggal", async () => {
    const { staff, a, b } = await twoProjects();
    await api("PATCH", `/projects/${b.id}`, {
      cookie: staff.cookie,
      body: { funnel_status: "won" },
    });
    const viaSingle = await readDetail(staff, b.id);

    await bulkOk(staff, [a.id], { funnel_status: "won" });
    const viaBulk = await readDetail(staff, a.id);
    expect(viaBulk.funnel_status).toBe("won");
    expect(viaBulk.is_closed).toBe(true);
    expect(viaBulk.current_stage).toBe(viaSingle.current_stage);
    expect(viaBulk.stages.map((s) => s.stage)).toEqual(
      viaSingle.stages.map((s) => s.stage),
    );
    expect(viaBulk.stages.map((s) => s.stage)).toContain("close_won");
  });

  it("status terbuka membuka lagi deal yang sudah Won dan menghapus stage penutup", async () => {
    const { staff, a } = await twoProjects();
    await bulkOk(staff, [a.id], { funnel_status: "won" });
    await bulkOk(staff, [a.id], { funnel_status: "in_funnel" });
    const detail = await readDetail(staff, a.id);
    expect(detail.is_closed).toBe(false);
    expect(detail.stages.map((s) => s.stage)).not.toContain("close_won");
  });
});

describe("field deal", () => {
  it("mengisi lalu mengosongkan deal_type, target_close_month, distributor, deal_reg", async () => {
    const { staff, a, b } = await twoProjects();
    const result = await bulkOk(staff, [a.id, b.id], {
      deal_type: "renewal",
      target_close_month: "2027-03",
      distributor: "  Tech Data ",
      deal_reg: "DR-9",
    });
    expect(result.items.every((i) => i.ok)).toBe(true);
    for (const id of [a.id, b.id]) {
      expect(await readDetail(staff, id)).toMatchObject({
        deal_type: "renewal",
        target_close_month: "2027-03",
        distributor: "Tech Data",
        deal_reg: "DR-9",
      });
    }

    await bulkOk(staff, [a.id, b.id], {
      deal_type: null,
      target_close_month: null,
      distributor: "",
      deal_reg: "   ",
    });
    for (const id of [a.id, b.id]) {
      expect(await readDetail(staff, id)).toMatchObject({
        deal_type: null,
        target_close_month: null,
        distributor: null,
        deal_reg: null,
      });
    }
  });

  it("patch parsial tidak menyentuh field lain", async () => {
    const { staff, project } = await createOwnedProject({
      body: { deal_type: "new", distributor: "Ingram" },
    });
    await bulkOk(staff, [project.id], { deal_reg: "DR-1" });
    expect(await readDetail(staff, project.id)).toMatchObject({
      deal_type: "new",
      distributor: "Ingram",
      deal_reg: "DR-1",
    });
  });

  it("perubahan terlihat di list", async () => {
    const { staff, a } = await twoProjects();
    await bulkOk(staff, [a.id], { deal_type: "renewal" });
    const res = await api("GET", "/projects?page_size=100&deal_type=renewal", {
      cookie: staff.cookie,
    });
    const ids = (await readJson<ProjectListResponse>(res)).items.map(
      (p) => p.id,
    );
    expect(ids).toContain(a.id);
  });
});

describe("hasil campuran", () => {
  it("deal milik user lain (tidak terlihat) dan id tak dikenal gagal; sisanya tetap diterapkan", async () => {
    const { staff, a, b } = await twoProjects();
    const stranger = await createOwnedProject();
    const unknownId = crypto.randomUUID();

    const result = await bulkOk(
      staff,
      [a.id, stranger.project.id, unknownId, b.id],
      { deal_reg: "DR-MIX" },
    );
    expect(result.items.map((i) => i.id)).toEqual([
      a.id,
      stranger.project.id,
      unknownId,
      b.id,
    ]);
    expect(result.items.map((i) => i.ok)).toEqual([true, false, false, true]);
    expect(result.items[1]?.error).toBeTruthy();
    expect(result.items[2]?.error).toBeTruthy();
    expect(result.items[0]?.error).toBeNull();

    expect((await readDetail(staff, a.id)).deal_reg).toBe("DR-MIX");
    expect((await readDetail(staff, b.id)).deal_reg).toBe("DR-MIX");
    expect(
      (await readDetail(stranger.staff, stranger.project.id)).deal_reg,
    ).toBeNull();
    expect(await auditRowsFor("project", stranger.project.id)).not.toEqual(
      expect.arrayContaining([expect.objectContaining({ action: "update" })]),
    );
  });

  it("project yang sudah dihapus dilaporkan gagal tanpa menghentikan yang lain", async () => {
    const { staff, a, b } = await twoProjects();
    const del = await api("DELETE", `/projects/${a.id}`, {
      cookie: staff.cookie,
    });
    expect(del.status).toBe(200);
    const result = await bulkOk(staff, [a.id, b.id], { deal_type: "new" });
    expect(result.items.map((i) => i.ok)).toEqual([false, true]);
  });
});

describe("audit", () => {
  it("satu baris audit update per deal yang berubah, dengan before/after", async () => {
    const { staff, a, b } = await twoProjects();
    const stranger = await createOwnedProject();
    const beforeA = (await auditRowsFor("project", a.id)).length;
    const beforeB = (await auditRowsFor("project", b.id)).length;

    await bulkOk(staff, [a.id, b.id, stranger.project.id], {
      deal_type: "renewal",
    });

    for (const [id, before] of [
      [a.id, beforeA],
      [b.id, beforeB],
    ] as const) {
      const rows = await auditRowsFor("project", id);
      expect(rows).toHaveLength(before + 1);
      const last = rows[rows.length - 1];
      expect(last?.action).toBe("update");
      expect(last?.actorPersonnelId).toBe(staff.actor.personnelId);
      const changes = JSON.parse(last?.changesJson ?? "{}");
      expect(changes.after).toMatchObject({ deal_type: "renewal" });
    }
    const strangerRows = await auditRowsFor("project", stranger.project.id);
    expect(strangerRows.filter((r) => r.action === "update")).toHaveLength(0);
  });

  it("status berubah tercatat di audit", async () => {
    const { staff, a } = await twoProjects();
    await addStage(staff, a.id, {
      stage: "presentation",
      date: jakartaToday(),
    });
    await bulkOk(staff, [a.id], { funnel_status: "dropped" });
    const rows = await auditRowsFor("project", a.id);
    const last = rows[rows.length - 1];
    expect(JSON.parse(last?.changesJson ?? "{}").after).toMatchObject({
      funnel_status: "dropped",
    });
  });
});

describe("validasi dan akses", () => {
  it("ids kosong, >100, dobel, bukan array -> 400", async () => {
    const me = await createTestActor({ role: "staff" });
    const patch = { deal_reg: "X" };
    const cases: unknown[] = [
      { ids: [], patch },
      { ids: Array.from({ length: 101 }, (_, i) => `id-${i}`), patch },
      { ids: ["a", "a"], patch },
      { ids: "a", patch },
      { ids: [""], patch },
      { patch },
    ];
    for (const body of cases) {
      const res = await bulk(me, body);
      expect(res.status, JSON.stringify(body).slice(0, 60)).toBe(400);
    }
  });

  it("tepat 100 id diterima (semua gagal karena tak dikenal, tapi 200)", async () => {
    const me = await createTestActor({ role: "staff" });
    const ids = Array.from({ length: 100 }, () => crypto.randomUUID());
    const result = await bulkOk(me, ids, { deal_reg: "X" });
    expect(result.items).toHaveLength(100);
    expect(result.items.every((i) => !i.ok)).toBe(true);
  });

  it("patch kosong atau hanya undefined -> 400", async () => {
    const me = await createTestActor({ role: "staff" });
    for (const patch of [{}, undefined]) {
      const res = await bulk(me, { ids: ["a"], patch });
      expect(res.status).toBe(400);
    }
  });

  it("nilai patch tidak valid -> 400", async () => {
    const me = await createTestActor({ role: "staff" });
    const bad = [
      { funnel_status: "unknown" },
      { deal_type: "upsell" },
      { target_close_month: "2026-13" },
      { target_close_month: "2026-1" },
      { distributor: "x".repeat(101) },
      { deal_reg: "x".repeat(61) },
      { deal_value: 5 },
    ];
    for (const patch of bad) {
      const res = await bulk(me, { ids: ["a"], patch });
      expect(res.status, JSON.stringify(patch)).toBe(400);
      expect((await readJson<ErrorBody>(res)).error.code).toBe("validation");
    }
  });

  it("tanpa login dibalas 401", async () => {
    const res = await bulk(undefined, { ids: ["a"], patch: { deal_reg: "X" } });
    expect(res.status).toBe(401);
  });

  it("route /bulk tidak terbaca sebagai /:id", async () => {
    const me = await createTestActor({ role: "staff" });
    const res = await bulk(me, { ids: ["a"], patch: { deal_reg: "X" } });
    expect(res.status).toBe(200);
  });
});
