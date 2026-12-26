// Deal bersama TPS ↔ PS dan status funnel bersama (PR B): sinkron status
// funnel dengan stage, gabung otomatis lintas divisi, melepas deal bersama,
// edit bersama, dan laporan yang tidak menghitung ganda.
import { env } from "cloudflare:workers";
import { eq } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import type { FunnelStatus } from "../../shared/funnel-status";
import { TENANT_HEADER } from "../../shared/tenant";
import type {
  ProjectCreateResponse,
  ProjectLinkCandidate,
  ProjectListResponse,
  ProjectView,
  ReportSummary,
} from "../../shared/types";
import { getDb, schema } from "../../worker/db/client";
import { api, type ErrorBody, readJson } from "../helpers/api";
import { createTestActor, type TestActor } from "../helpers/create-test-actor";
import {
  addStage,
  createCustomerFor,
  createSalesFor,
  deleteStage,
  expectCacheConsistent,
  readDetail,
  stageIdOf,
} from "../helpers/project-fixtures";
import { assignProducts, insertProduct } from "../helpers/seed-data";
import { insertTenant } from "../helpers/tenant-fixtures";
import { AUTH_WARMUP_TIMEOUT_MS, warmUpAuth } from "../helpers/warm-up-auth";

beforeAll(warmUpAuth, AUTH_WARMUP_TIMEOUT_MS);

type Side = {
  tenantId: string;
  owner: TestActor;
  other: TestActor;
  productId: string;
};

/** Tim baru di divisi `division`, dengan satu produk bernama `productName`. */
async function makeSide(
  division: "tps" | "ps",
  productName: string,
): Promise<Side> {
  const tenantId = await insertTenant();
  await getDb(env)
    .update(schema.tenants)
    .set({ division })
    .where(eq(schema.tenants.id, tenantId));
  const memberships = [{ tenantId }];
  const owner = await createTestActor({ role: "staff", memberships });
  const other = await createTestActor({ role: "staff", memberships });
  const productId = await insertProduct({ tenantId, name: productName });
  await assignProducts(owner.actor.personnelId, [productId], tenantId);
  return { tenantId, owner, other, productId };
}

async function makePair(): Promise<{
  tps: Side;
  ps: Side;
  customerId: string;
}> {
  const tps = await makeSide("tps", "Fortinet");
  const ps = await makeSide("ps", "fortinet");
  const customerId = await createCustomerFor(
    tps.owner,
    `Customer ${crypto.randomUUID().slice(0, 8)}`,
  );
  return { tps, ps, customerId };
}

function createBody(
  side: Side,
  customerId: string,
  salesPersonId: string,
  extra: Record<string, unknown> = {},
) {
  return {
    customer_id: customerId,
    product_ids: [side.productId],
    sales_person_id: salesPersonId,
    ...extra,
  };
}

async function postProject(
  side: Side,
  customerId: string,
  extra: Record<string, unknown> = {},
): Promise<Response> {
  return api("POST", "/projects", {
    cookie: side.owner.cookie,
    body: createBody(side, customerId, await createSalesFor(side.owner), extra),
  });
}

/** Buat project dan pastikan responsnya 201 (project baru). */
async function createNew(
  side: Side,
  customerId: string,
  extra: Record<string, unknown> = {},
): Promise<ProjectCreateResponse> {
  const response = await postProject(side, customerId, extra);
  expect(response.status).toBe(201);
  return readJson<ProjectCreateResponse>(response);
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
  return readJson<ProjectView>(response);
}

async function stageKeysOf(actor: TestActor, id: string): Promise<string[]> {
  return (await readDetail(actor, id)).stages.map((s) => s.stage).sort();
}

async function listItems(
  actor: TestActor,
  query: string,
): Promise<ProjectView[]> {
  const response = await api("GET", `/projects?page_size=100&${query}`, {
    cookie: actor.cookie,
  });
  expect(response.status).toBe(200);
  return (await readJson<ProjectListResponse>(response)).items;
}

async function auditCount(
  tenantId: string,
  projectId: string,
): Promise<number> {
  const rows = await getDb(env)
    .select()
    .from(schema.auditLog)
    .where(eq(schema.auditLog.entityId, projectId));
  return rows.filter(
    (row) => row.tenantId === tenantId && row.entity === "project",
  ).length;
}

async function candidates(
  side: Side,
  customerId: string,
  productIds: string[] = [side.productId],
): Promise<ProjectLinkCandidate[]> {
  const response = await api(
    "GET",
    `/projects/link-candidates?customer_id=${customerId}&product_ids=${productIds.join(",")}`,
    { cookie: side.owner.cookie },
  );
  expect(response.status).toBe(200);
  return readJson<ProjectLinkCandidate[]>(response);
}

describe("sinkron status funnel dengan stage (satu project)", () => {
  it("status mengikuti grup stage, status manual bertahan, dan Won/Lost/Dropped mengatur stage penutup", async () => {
    const tps = await makeSide("tps", "Fortinet");
    const customerId = await createCustomerFor(tps.owner, "Cust Funnel");
    const created = await createNew(tps, customerId, {
      stage_keys: ["presentation"],
    });
    const id = created.id;
    expect(created.funnel_status).toBe("above_funnel");

    const inFunnel = await patchProject(tps.owner, id, {
      stage_keys: ["presentation", "sizing"],
    });
    expect(inFunnel.funnel_status).toBe("in_funnel");

    const commit = await patchProject(tps.owner, id, {
      funnel_status: "commit",
    });
    expect(commit.funnel_status).toBe("commit");

    // Stage di grup yang sama dengan stage sekarang tidak mengubah status.
    const withDemo = await patchProject(tps.owner, id, {
      stage_keys: ["presentation", "sizing", "demo_solution"],
    });
    expect(withDemo.funnel_status).toBe("commit");

    const won = await patchProject(tps.owner, id, { funnel_status: "won" });
    expect(won.funnel_status).toBe("won");
    expect(won.is_closed).toBe(true);
    expect(await stageKeysOf(tps.owner, id)).toContain("close_won");
    await expectCacheConsistent(tps.owner, id);

    const reopened = await patchProject(tps.owner, id, {
      funnel_status: "in_funnel",
    });
    expect(reopened.funnel_status).toBe("in_funnel");
    expect(reopened.is_closed).toBe(false);
    expect(await stageKeysOf(tps.owner, id)).not.toContain("close_won");
    await expectCacheConsistent(tps.owner, id);

    const dropped = await patchProject(tps.owner, id, {
      funnel_status: "dropped",
    });
    expect(dropped.funnel_status).toBe("dropped");
    expect(dropped.is_closed).toBe(true);
    const keys = await stageKeysOf(tps.owner, id);
    expect(keys).not.toContain("close_won");
    expect(keys).not.toContain("close_lost");

    const closed = await listItems(tps.owner, "status=closed");
    expect(closed.map((p) => p.id)).toContain(id);
    const filtered = await listItems(tps.owner, "funnel_status=dropped");
    expect(filtered.map((p) => p.id)).toEqual([id]);

    // Stage non-final tidak membuka kembali deal yang di-drop.
    const response = await addStage(tps.owner, id, { stage: "assessment" });
    expect(response.status).toBe(201);
    const afterStage = await readDetail(tps.owner, id);
    expect(afterStage.funnel_status).toBe("dropped");
    expect(afterStage.is_closed).toBe(true);
  });

  it("menghapus stage penutup di project Won membuka lagi ke grup stage sekarang", async () => {
    const tps = await makeSide("tps", "Fortinet");
    const customerId = await createCustomerFor(tps.owner, "Cust Reopen");
    const created = await createNew(tps, customerId, {
      stage_keys: ["presentation", "sizing"],
    });
    const won = await patchProject(tps.owner, created.id, {
      funnel_status: "won",
    });
    expect(won.is_closed).toBe(true);

    const detail = await readDetail(tps.owner, created.id);
    const response = await deleteStage(
      tps.owner,
      created.id,
      stageIdOf(detail, "close_won"),
    );
    expect(response.status).toBe(200);

    const after = await expectCacheConsistent(tps.owner, created.id);
    expect(after.funnel_status).toBe("in_funnel");
    expect(after.is_closed).toBe(false);
  });

  it("status awal diturunkan dari stage, atau diambil dari funnel_status saat create", async () => {
    const tps = await makeSide("tps", "Fortinet");
    const customerId = await createCustomerFor(tps.owner, "Cust Awal");
    const derived = await createNew(tps, customerId, {
      stage_keys: ["presentation", "tech_proposal"],
      link: "new",
    });
    expect(derived.funnel_status).toBe("commit");

    const explicit = await createNew(tps, customerId, {
      funnel_status: "dropped",
      link: "new",
    });
    expect(explicit.funnel_status).toBe("dropped");
    expect(explicit.is_closed).toBe(true);
  });
});

describe("gabung otomatis deal lintas divisi", () => {
  it("PS membuat deal yang sama (produk beda huruf besar) -> bergabung ke project TPS", async () => {
    const { tps, ps, customerId } = await makePair();
    const origin = await createNew(tps, customerId);

    const response = await postProject(ps, customerId);
    expect(response.status).toBe(200);
    const joined = await readJson<ProjectCreateResponse>(response);
    expect(joined.joined).toBe(true);
    expect(joined.id).toBe(origin.id);
    expect(joined.divisions).toHaveLength(2);
    const psDivision = joined.divisions.find((d) => d.division === "ps");
    expect(psDivision?.owner.id).toBe(ps.owner.actor.personnelId);
    expect(psDivision?.is_origin).toBe(false);
    expect(joined.divisions.find((d) => d.division === "tps")?.is_origin).toBe(
      true,
    );

    const seen = await api("GET", `/projects/${origin.id}`, {
      cookie: ps.owner.cookie,
    });
    expect(seen.status).toBe(200);

    expect(await auditCount(ps.tenantId, origin.id)).toBeGreaterThanOrEqual(1);
    const tpsRows = await getDb(env)
      .select()
      .from(schema.auditLog)
      .where(eq(schema.auditLog.entityId, origin.id));
    const joinedAudit = tpsRows.filter((row) =>
      row.changesJson.includes("division_joined"),
    );
    expect(joinedAudit.map((row) => row.tenantId).sort()).toEqual(
      [ps.tenantId, tps.tenantId].sort(),
    );
  });

  it("link: new selalu membuat project terpisah", async () => {
    const { tps, ps, customerId } = await makePair();
    const origin = await createNew(tps, customerId);
    const separate = await createNew(ps, customerId, { link: "new" });
    expect(separate.joined).toBe(false);
    expect(separate.id).not.toBe(origin.id);
    expect(separate.divisions).toHaveLength(1);
  });

  it("dua kandidat -> 409 link_required; kandidat hanya memuat field ringkas; link=<id> bergabung", async () => {
    const { tps, ps, customerId } = await makePair();
    const first = await createNew(tps, customerId, { deal_value: 5000 });
    const second = await createNew(tps, customerId, { link: "new" });

    const response = await postProject(ps, customerId);
    expect(response.status).toBe(409);
    const body = await readJson<ErrorBody>(response);
    expect(body.error.fields?.link).toBe("link_required");

    const list = await candidates(ps, customerId);
    expect(list.map((c) => c.id).sort()).toEqual([first.id, second.id].sort());
    for (const item of list) {
      expect(Object.keys(item).sort()).toEqual(
        [
          "created_at",
          "division",
          "funnel_status",
          "id",
          "owner_short_name",
          "products",
          "project_name",
          "tenant",
        ].sort(),
      );
      expect(item.products).toEqual(["Fortinet"]);
      expect(item.division).toBe("tps");
    }

    const joined = await postProject(ps, customerId, { link: second.id });
    expect(joined.status).toBe(200);
    expect((await readJson<ProjectCreateResponse>(joined)).id).toBe(second.id);
  });

  it("bukan kandidat: closed, customer lain, produk beda, divisi sama, sudah diikuti PS lain", async () => {
    const { tps, ps, customerId } = await makePair();

    const closed = await createNew(tps, customerId, { link: "new" });
    await patchProject(tps.owner, closed.id, { funnel_status: "dropped" });
    expect(await candidates(ps, customerId)).toEqual([]);

    const otherCustomer = await createCustomerFor(tps.owner, "Cust Lain");
    await createNew(tps, otherCustomer);
    expect(await candidates(ps, customerId)).toEqual([]);

    // Produk tidak beririsan nama: PS memakai produk lain.
    const otherProduct = await insertProduct({
      tenantId: ps.tenantId,
      name: "Palo Alto",
    });
    await assignProducts(
      ps.owner.actor.personnelId,
      [otherProduct],
      ps.tenantId,
    );
    await createNew(tps, customerId, { link: "new" });
    expect(await candidates(ps, customerId, [otherProduct])).toEqual([]);

    // Divisi sama: TPS lain tidak melihat project TPS sebagai kandidat.
    const tpsPeer = await makeSide("tps", "Fortinet");
    expect(await candidates(tpsPeer, customerId)).toEqual([]);
  });

  it("deal yang sudah diikuti PS lain tidak jadi kandidat PS kedua", async () => {
    const { tps, ps, customerId } = await makePair();
    const origin = await createNew(tps, customerId);
    const joined = await postProject(ps, customerId);
    expect(joined.status).toBe(200);

    const ps2 = await makeSide("ps", "FORTINET");
    expect(await candidates(ps2, customerId)).toEqual([]);
    const separate = await postProject(ps2, customerId);
    expect(separate.status).toBe(201);
    expect((await readJson<ProjectCreateResponse>(separate)).id).not.toBe(
      origin.id,
    );
  });

  it("link ke id yang bukan kandidat -> 400 fields.link", async () => {
    const { tps, ps, customerId } = await makePair();
    await createNew(tps, customerId);
    const response = await postProject(ps, customerId, {
      link: "prj_tidak_ada",
    });
    expect(response.status).toBe(400);
    expect(
      (await readJson<ErrorBody>(response)).error.fields?.link,
    ).toBeTruthy();
  });
});

describe("melepas deal bersama", () => {
  async function sharedDeal(extra: Record<string, unknown> = {}) {
    const pair = await makePair();
    const origin = await createNew(pair.tps, pair.customerId, {
      stage_keys: ["presentation", "sizing"],
      notes: "Catatan deal",
      deal_value: 12000,
      ...extra,
    });
    const joined = await postProject(pair.ps, pair.customerId);
    expect(joined.status).toBe(200);
    return { ...pair, origin };
  }

  function leave(actor: TestActor, id: string, tenantId: string) {
    return api("POST", `/projects/${id}/leave`, {
      cookie: actor.cookie,
      body: { tenant_id: tenantId },
    });
  }

  it("owner PS melepas -> salinan di tim PS, project asal kembali satu divisi", async () => {
    const { tps, ps, origin } = await sharedDeal();

    const response = await leave(ps.owner, origin.id, ps.tenantId);
    expect(response.status).toBe(201);
    const copy = await readJson<ProjectView>(response);
    expect(copy.id).not.toBe(origin.id);
    expect(copy.tenant.id).toBe(ps.tenantId);
    expect(copy.owner.id).toBe(ps.owner.actor.personnelId);
    expect(copy.funnel_status).toBe("in_funnel");
    expect(copy.customer.id).toBe(origin.customer.id);
    expect(copy.notes).toBe("Catatan deal");
    expect(copy.deal_value).toBe(12000);
    expect(copy.product_ids).toEqual([ps.productId]);

    const originAfter = await readDetail(tps.owner, origin.id);
    expect(originAfter.divisions).toHaveLength(1);
    const gone = await api("GET", `/projects/${origin.id}`, {
      cookie: ps.owner.cookie,
    });
    expect(gone.status).toBe(404);
    expect(await auditCount(ps.tenantId, origin.id)).toBeGreaterThanOrEqual(2);
    expect(await auditCount(tps.tenantId, origin.id)).toBeGreaterThanOrEqual(2);
  });

  it("divisi asal tidak bisa melepas (409)", async () => {
    const { tps, origin } = await sharedDeal();
    const response = await leave(tps.owner, origin.id, tps.tenantId);
    expect(response.status).toBe(409);
  });

  it("staff TPS tidak bisa mengeluarkan divisi PS (tim PS bukan pilihannya: 404)", async () => {
    const { tps, ps, origin } = await sharedDeal();
    const response = await leave(tps.owner, origin.id, ps.tenantId);
    expect(response.status).toBe(404);
  });

  it("anggota PS di luar jangkauan owner PS tidak melihat deal, jadi tidak bisa melepas (404)", async () => {
    const { ps, origin } = await sharedDeal();
    const response = await leave(ps.other, origin.id, ps.tenantId);
    expect(response.status).toBe(404);
  });

  it("deal yang sudah closed tidak bisa dilepas (409)", async () => {
    const { ps, origin } = await sharedDeal();
    await patchProject(ps.owner, origin.id, { funnel_status: "lost" });
    const response = await leave(ps.owner, origin.id, ps.tenantId);
    expect(response.status).toBe(409);
  });

  it("tim PS tanpa produk bernama sama yang aktif -> 409", async () => {
    const { ps, origin } = await sharedDeal();
    await getDb(env)
      .update(schema.products)
      .set({ active: false })
      .where(eq(schema.products.id, ps.productId));
    const response = await leave(ps.owner, origin.id, ps.tenantId);
    expect(response.status).toBe(409);
  });
});

describe("edit bersama dan laporan", () => {
  it("owner PS mengubah funnel_status, staff TPS melihat status baru", async () => {
    const { tps, ps, customerId } = await makePair();
    const origin = await createNew(tps, customerId, {
      stage_keys: ["presentation"],
    });
    expect((await postProject(ps, customerId)).status).toBe(200);

    const updated = await patchProject(ps.owner, origin.id, {
      funnel_status: "commit" satisfies FunnelStatus,
    });
    expect(updated.funnel_status).toBe("commit");
    expect((await readDetail(tps.owner, origin.id)).funnel_status).toBe(
      "commit",
    );
  });

  async function reportFor(
    admin: TestActor,
    tenantIds: string[],
  ): Promise<ReportSummary> {
    const response = await api("GET", "/reports/summary?month=ALL", {
      cookie: admin.cookie,
      headers: { [TENANT_HEADER]: tenantIds.join(",") },
    });
    expect(response.status).toBe(200);
    return readJson<ReportSummary>(response);
  }

  it("deal bersama dihitung sekali di KPI gabungan, tapi di kedua tim pada by_tenant", async () => {
    const { tps, ps, customerId } = await makePair();
    const origin = await createNew(tps, customerId);
    expect((await postProject(ps, customerId)).status).toBe(200);
    const admin = await createTestActor({ role: "manager", isAdmin: true });

    const both = await reportFor(admin, [tps.tenantId, ps.tenantId]);
    expect(both.kpi.projects_handled).toBe(1);
    expect(both.by_tenant?.map((row) => row.kpi.projects_handled)).toEqual(
      expect.arrayContaining([1, 1]),
    );
    expect(both.by_tenant).toHaveLength(2);
    expect(
      both.attention.stale.filter((p) => p.id === origin.id).length,
    ).toBeLessThanOrEqual(1);
  });

  it("pilihan hanya tim PS mengkredit owner PS di breakdown dan total", async () => {
    const { tps, ps, customerId } = await makePair();
    await createNew(tps, customerId);
    expect((await postProject(ps, customerId)).status).toBe(200);
    const admin = await createTestActor({ role: "manager", isAdmin: true });

    const onlyPs = await reportFor(admin, [ps.tenantId]);
    expect(onlyPs.kpi.projects_handled).toBe(1);
    expect(onlyPs.breakdown.total.projects_handled).toBe(1);
    const ownerRow = onlyPs.breakdown.rows.find(
      (row) => row.personnel.id === ps.owner.actor.personnelId,
    );
    expect(ownerRow?.projects_handled).toBe(1);
    expect(
      onlyPs.breakdown.rows.some(
        (row) => row.personnel.id === tps.owner.actor.personnelId,
      ),
    ).toBe(false);
  });
});

describe("hak hapus dan join bersamaan", () => {
  it("tim yang bergabung tidak bisa menghapus deal; tim asal bisa", async () => {
    const pair = await makePair();
    const origin = await createNew(pair.tps, pair.customerId);
    const joined = await postProject(pair.ps, pair.customerId);
    expect(joined.status).toBe(200);

    const psView = await readJson<ProjectCreateResponse>(joined);
    expect(psView.can_edit).toBe(true);
    expect(psView.can_delete).toBe(false);

    const denied = await api("DELETE", `/projects/${origin.id}`, {
      cookie: pair.ps.owner.cookie,
    });
    expect(denied.status).toBe(403);

    const allowed = await api("DELETE", `/projects/${origin.id}`, {
      cookie: pair.tps.owner.cookie,
    });
    expect(allowed.status).toBe(200);
  });

  it("dua tim PS bergabung bersamaan: hanya satu yang masuk", async () => {
    const pair = await makePair();
    const second = await makeSide("ps", "FORTINET");
    const origin = await createNew(pair.tps, pair.customerId);
    const [a, b] = await Promise.all([
      postProject(pair.ps, pair.customerId, { link: origin.id }),
      postProject(second, pair.customerId, { link: origin.id }),
    ]);
    const [winner, loser] = [a.status, b.status].sort((x, y) => x - y);
    expect(winner).toBe(200);
    // Yang kalah: 400 (sudah bukan kandidat) atau 409 (join bersyarat).
    expect(loser === 400 || loser === 409).toBe(true);
    const rows = await getDb(env)
      .select()
      .from(schema.projectDivisions)
      .where(eq(schema.projectDivisions.projectId, origin.id));
    expect(rows).toHaveLength(2);
  });
});
