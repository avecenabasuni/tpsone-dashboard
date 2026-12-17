// GET /api/reports/insights: kuartal, funnel, produk, deal mix, distributor,
// leaderboard, dan scoping Pilihan_Tenant (deal bersama dihitung sekali).
import { env } from "cloudflare:workers";
import { beforeAll, describe, expect, it } from "vitest";
import type { FunnelStatus } from "../../shared/funnel-status";
import { TENANT_HEADER } from "../../shared/tenant";
import type { InsightsResponse } from "../../shared/types";
import { getDb, schema } from "../../worker/db/client";
import { api, readJson } from "../helpers/api";
import { createTestActor, type TestActor } from "../helpers/create-test-actor";
import { insertProduct } from "../helpers/seed-data";
import { insertTenant } from "../helpers/tenant-fixtures";
import { AUTH_WARMUP_TIMEOUT_MS, warmUpAuth } from "../helpers/warm-up-auth";

beforeAll(warmUpAuth, AUTH_WARMUP_TIMEOUT_MS);

type Side = { tenantId: string; owner1: TestActor; owner2: TestActor };

async function makeSide(): Promise<Side> {
  const tenantId = await insertTenant();
  const memberships = [{ tenantId }];
  return {
    tenantId,
    owner1: await createTestActor({ role: "staff", memberships }),
    owner2: await createTestActor({ role: "staff", memberships }),
  };
}

async function customerId(createdBy: string): Promise<string> {
  const id = `cus_ins_${crypto.randomUUID()}`;
  const now = Date.now();
  await getDb(env).insert(schema.customers).values({
    id,
    name: id,
    normalizedName: id,
    createdBy,
    createdAt: now,
    updatedAt: now,
  });
  return id;
}

type ProjectSeed = {
  side: Side;
  owner: TestActor;
  value: number;
  currency?: "IDR" | "USD";
  status: FunnelStatus;
  stage?: "close_won" | "close_lost";
  stageDate?: string;
  targetMonth?: string;
  dealType?: "new" | "renewal";
  distributor?: string;
  productIds?: string[];
  deleted?: boolean;
};

async function insertProject(seed: ProjectSeed): Promise<string> {
  const db = getDb(env);
  const id = `prj_ins_${crypto.randomUUID()}`;
  const now = Date.now();
  const ownerId = seed.owner.actor.personnelId;
  await db.insert(schema.projects).values({
    id,
    customerId: await customerId(ownerId),
    ownerId,
    dealValue: seed.value,
    dealCurrency: seed.currency ?? "IDR",
    currentStage: seed.stage ?? null,
    isClosed: seed.status === "won" || seed.status === "lost",
    funnelStatus: seed.status,
    targetCloseMonth: seed.targetMonth ?? null,
    dealType: seed.dealType ?? null,
    distributor: seed.distributor ?? null,
    createdBy: ownerId,
    createdAt: now,
    updatedAt: now,
    deletedAt: seed.deleted ? now : null,
    tenantId: seed.side.tenantId,
  });
  if (seed.stage && seed.stageDate) {
    await db.insert(schema.projectStages).values({
      id: `stg_ins_${crypto.randomUUID()}`,
      projectId: id,
      stage: seed.stage,
      date: seed.stageDate,
      createdBy: ownerId,
      createdAt: now,
      tenantId: seed.side.tenantId,
    });
  }
  for (const productId of seed.productIds ?? []) {
    await db.insert(schema.projectProducts).values({
      projectId: id,
      productId,
      tenantId: seed.side.tenantId,
    });
  }
  return id;
}

async function putTarget(
  admin: TestActor,
  name: string,
  year: number,
  currency: "IDR" | "USD",
  q: [number, number, number, number],
) {
  const response = await api("PUT", "/targets", {
    cookie: admin.cookie,
    body: {
      product_name: name,
      year,
      currency,
      q1: q[0],
      q2: q[1],
      q3: q[2],
      q4: q[3],
    },
  });
  expect(response.status).toBe(200);
}

async function insights(
  actor: TestActor,
  tenantIds: string[],
  year: number,
  quarter: number,
): Promise<InsightsResponse> {
  const response = await api(
    "GET",
    `/reports/insights?year=${year}&quarter=${quarter}`,
    { cookie: actor.cookie, headers: { [TENANT_HEADER]: tenantIds.join(",") } },
  );
  expect(response.status).toBe(200);
  return readJson<InsightsResponse>(response);
}

const YEAR = 2031;

async function buildDataset() {
  const admin = await createTestActor({ isAdmin: true });
  const a = await makeSide();
  const b = await makeSide();
  const fortA = await insertProduct({ tenantId: a.tenantId, name: "Fortinet" });
  const fortB = await insertProduct({ tenantId: b.tenantId, name: "FORTINET" });
  const veeamB = await insertProduct({ tenantId: b.tenantId, name: "Veeam" });

  await putTarget(admin, "Fortinet", YEAR, "IDR", [100, 200, 30, 40]);
  await putTarget(admin, "Fortinet", YEAR, "USD", [0, 50, 0, 0]);
  await putTarget(admin, "Veeam", YEAR, "IDR", [0, 300, 0, 0]);
  // Tahun lain tidak ikut.
  await putTarget(admin, "Fortinet", YEAR + 1, "IDR", [999, 999, 999, 999]);

  const won = (
    side: Side,
    owner: TestActor,
    value: number,
    date: string,
    productIds: string[] = [],
  ) =>
    insertProject({
      side,
      owner,
      value,
      status: "won",
      stage: "close_won",
      stageDate: date,
      productIds,
    });
  const lost = (side: Side, owner: TestActor, date: string) =>
    insertProject({
      side,
      owner,
      value: 5,
      status: "lost",
      stage: "close_lost",
      stageDate: date,
    });

  await won(a, a.owner1, 1000, "2031-04-10", [fortA]);
  await won(b, b.owner1, 600, "2031-05-05", [fortB, veeamB]);
  await won(a, a.owner1, 400, "2031-01-15");
  await lost(a, a.owner2, "2031-05-20");
  await lost(b, b.owner1, "2031-06-01");
  await lost(a, a.owner1, "2030-05-01");

  await insertProject({
    side: a,
    owner: a.owner1,
    value: 200,
    status: "commit",
    targetMonth: "2031-05",
    dealType: "new",
    distributor: "Distri X",
    productIds: [fortA],
  });
  await insertProject({
    side: b,
    owner: b.owner1,
    value: 10,
    currency: "USD",
    status: "in_funnel",
    targetMonth: "2031-06",
    dealType: "renewal",
    distributor: "distri x",
    productIds: [fortB],
  });
  await insertProject({
    side: a,
    owner: a.owner1,
    value: 50,
    status: "above_funnel",
    targetMonth: "2031-04",
  });
  await insertProject({
    side: a,
    owner: a.owner1,
    value: 70,
    status: "commit",
    targetMonth: "2031-08",
    dealType: "new",
    productIds: [fortA],
  });
  await insertProject({
    side: a,
    owner: a.owner1,
    value: 25,
    status: "in_funnel",
    targetMonth: "2032-05",
  });
  await insertProject({
    side: a,
    owner: a.owner1,
    value: 9999,
    status: "commit",
    targetMonth: "2031-05",
    deleted: true,
  });
  // Deal bersama: asal A, ikut dipegang B.
  const shared = await insertProject({
    side: a,
    owner: a.owner1,
    value: 80,
    status: "in_funnel",
    targetMonth: "2031-05",
  });
  await getDb(env).insert(schema.projectDivisions).values({
    projectId: shared,
    tenantId: b.tenantId,
    ownerId: b.owner1.actor.personnelId,
    joinedAt: Date.now(),
    joinedBy: b.owner1.actor.personnelId,
  });
  return { admin, a, b };
}

describe("GET /api/reports/insights", () => {
  it("menghitung kuartal, funnel, produk, deal mix, distributor, dan leaderboard", async () => {
    const { admin, a, b } = await buildDataset();
    const result = await insights(admin, [a.tenantId, b.tenantId], YEAR, 2);

    expect(result.year).toBe(YEAR);
    expect(result.quarter).toBe(2);
    expect(result.quarters.map((q) => q.quarter)).toEqual([1, 2, 3, 4]);
    const [q1, q2, q3, q4] = result.quarters;
    expect(q1?.won).toEqual({ idr: 400, usd: 0 });
    expect(q2?.won).toEqual({ idr: 1600, usd: 0 });
    expect(q3?.won).toEqual({ idr: 0, usd: 0 });
    // Target: jumlah semua produk per kuartal, IDR dan USD terpisah.
    expect(q1?.target).toEqual({ idr: 100, usd: 0 });
    expect(q2?.target).toEqual({ idr: 500, usd: 50 });
    expect(q3?.target).toEqual({ idr: 30, usd: 0 });
    expect(q4?.target).toEqual({ idr: 40, usd: 0 });
    // Deal open per target_close_month; deal bersama sekali saja.
    expect(q2?.commit).toEqual({ idr: 200, usd: 0 });
    expect(q2?.in_funnel).toEqual({ idr: 80, usd: 10 });
    expect(q2?.above_funnel).toEqual({ idr: 50, usd: 0 });
    expect(q3?.commit).toEqual({ idr: 70, usd: 0 });
    expect(q4?.commit).toEqual({ idr: 0, usd: 0 });

    // Funnel: semua deal open (tahun apa pun), tanpa yang dihapus.
    expect(result.funnel).toEqual([
      { status: "above_funnel", count: 1, value: { idr: 50, usd: 0 } },
      { status: "in_funnel", count: 3, value: { idr: 105, usd: 10 } },
      { status: "commit", count: 2, value: { idr: 270, usd: 0 } },
    ]);

    // Produk Q2: nama sama lintas tim digabung, deal multi-produk dibagi rata,
    // forecast = commit + in_funnel kuartal itu.
    expect(result.products).toEqual([
      {
        name: "Fortinet",
        target: { idr: 200, usd: 50 },
        won: { idr: 1300, usd: 0 },
        forecast: { idr: 200, usd: 10 },
      },
      {
        name: "Veeam",
        target: { idr: 300, usd: 0 },
        won: { idr: 300, usd: 0 },
        forecast: { idr: 0, usd: 0 },
      },
    ]);

    expect(result.deal_mix).toEqual([
      { type: "new", count: 2 },
      { type: "renewal", count: 1 },
      { type: "unset", count: 3 },
    ]);

    // Distributor digabung tanpa peduli huruf besar/kecil.
    expect(result.distributors).toHaveLength(1);
    expect(result.distributors[0]?.name.toLowerCase()).toBe("distri x");
    expect(result.distributors[0]?.count).toBe(2);
    expect(result.distributors[0]?.value).toEqual({ idr: 200, usd: 10 });

    // Leaderboard Q2 urut nilai won IDR.
    expect(
      result.leaderboard.map((l) => [
        l.personnel.id,
        l.won_count,
        l.won.idr,
        l.lost_count,
        l.win_rate,
      ]),
    ).toEqual([
      [a.owner1.actor.personnelId, 1, 1000, 0, 1],
      [b.owner1.actor.personnelId, 1, 600, 1, 0.5],
      [a.owner2.actor.personnelId, 0, 0, 1, 0],
    ]);
  });

  it("kuartal lain mengubah produk dan leaderboard", async () => {
    const { admin, a, b } = await buildDataset();
    const q3 = await insights(admin, [a.tenantId, b.tenantId], YEAR, 3);
    expect(q3.products).toEqual([
      {
        name: "Fortinet",
        target: { idr: 30, usd: 0 },
        won: { idr: 0, usd: 0 },
        forecast: { idr: 70, usd: 0 },
      },
    ]);
    expect(q3.leaderboard).toEqual([]);
    const q1 = await insights(admin, [a.tenantId, b.tenantId], YEAR, 1);
    expect(q1.leaderboard).toHaveLength(1);
    expect(q1.leaderboard[0]?.won.idr).toBe(400);
  });

  it("tahun tanpa data menghasilkan struktur kosong", async () => {
    const admin = await createTestActor({ isAdmin: true });
    const side = await makeSide();
    const result = await insights(admin, [side.tenantId], 2090, 1);
    expect(result.quarters).toHaveLength(4);
    expect(result.products).toEqual([]);
    expect(result.leaderboard).toEqual([]);
    expect(result.distributors).toEqual([]);
    expect(result.funnel.map((f) => f.count)).toEqual([0, 0, 0]);
    expect(result.deal_mix.map((m) => m.count)).toEqual([0, 0, 0]);
  });

  it("Pilihan_Tenant tanpa tim B tidak menampilkan project B", async () => {
    const { admin, a } = await buildDataset();
    const onlyA = await insights(admin, [a.tenantId], YEAR, 2);
    // Won Q2 hanya P1 milik A; deal Won B (600) tidak terlihat.
    expect(onlyA.quarters[1]?.won).toEqual({ idr: 1000, usd: 0 });
    expect(onlyA.quarters[1]?.in_funnel).toEqual({ idr: 80, usd: 0 });
    expect(onlyA.deal_mix.find((m) => m.type === "renewal")?.count).toBe(0);
    expect(onlyA.leaderboard.map((l) => l.personnel.id).sort()).toEqual(
      [a.owner1.actor.personnelId, a.owner2.actor.personnelId].sort(),
    );
    // Target tetap global.
    expect(onlyA.quarters[1]?.target).toEqual({ idr: 500, usd: 50 });
  });

  it("deal bersama dua tim dihitung sekali, owner = owner project", async () => {
    const admin = await createTestActor({ isAdmin: true });
    const a = await makeSide();
    const b = await makeSide();
    const id = await insertProject({
      side: a,
      owner: a.owner1,
      value: 700,
      status: "won",
      stage: "close_won",
      stageDate: "2033-02-02",
    });
    await getDb(env).insert(schema.projectDivisions).values({
      projectId: id,
      tenantId: b.tenantId,
      ownerId: b.owner1.actor.personnelId,
      joinedAt: Date.now(),
    });
    const both = await insights(admin, [a.tenantId, b.tenantId], 2033, 1);
    expect(both.quarters[0]?.won).toEqual({ idr: 700, usd: 0 });
    expect(both.leaderboard).toHaveLength(1);
    expect(both.leaderboard[0]?.won_count).toBe(1);
    // Terlihat juga bila hanya tim B yang dipilih.
    const onlyB = await insights(admin, [b.tenantId], 2033, 1);
    expect(onlyB.quarters[0]?.won).toEqual({ idr: 700, usd: 0 });
  });

  it("validasi query: kuartal 0/5 dan tahun salah -> 400", async () => {
    const admin = await createTestActor({ isAdmin: true });
    for (const q of [
      "year=2031&quarter=0",
      "year=2031&quarter=5",
      "year=1999&quarter=1",
      "quarter=1",
      "year=2031",
    ]) {
      const response = await api("GET", `/reports/insights?${q}`, {
        cookie: admin.cookie,
      });
      expect(response.status, q).toBe(400);
    }
  });
});
