import { env } from "cloudflare:workers";
import { eq } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import { addDays } from "../../shared/dates";
import type { ReportSummary } from "../../shared/types";
import { getDb, schema } from "../../worker/db/client";
import { api, type ErrorBody, readJson } from "../helpers/api";
import {
  createTestActor,
  setPersonnelActive,
  type TestActor,
} from "../helpers/create-test-actor";
import {
  addStage,
  createCustomerFor,
  createSalesFor,
  jakartaOffset,
  jakartaToday,
} from "../helpers/project-fixtures";
import { assignProducts, insertProduct } from "../helpers/seed-data";
import { AUTH_WARMUP_TIMEOUT_MS, warmUpAuth } from "../helpers/warm-up-auth";

beforeAll(warmUpAuth, AUTH_WARMUP_TIMEOUT_MS);

/*
 * Fixture laporan. Semua angka di bawah dihitung manual dari data ini.
 * Scope: satu staff baru (tps = staff), sehingga data test lain tidak ikut terhitung.
 *
 * Project (owner = staff):
 *   P1  2 produk, deal 100.000.000. Stage: presentation 2026-05-05, poc 2026-05-20. Open.
 *   P2  1 produk, deal  50.000.000. Stage: presentation 2026-04-10, close_won 2026-05-31. Closed.
 *   P3  1 produk, deal  30.000.000. Stage: close_lost 2026-06-01. Aktivitas 2026-05-15. Closed.
 *   P4  1 produk, deal  20.000.000. Stage: poc 2026-04-20. poc_start 2026-04-01. Open.
 *
 * Aktivitas (personnel = staff):
 *   2026-04-29 (tanpa project), 2026-05-04, 2026-05-06 (tanpa project),
 *   2026-05-15 (P3), 2026-06-02 (tanpa project).
 *
 * Sertifikasi (personnel = staff):
 *   C1 training done 2026-05-10
 *   C2 certification pass 2026-05-20, expiry 2026-06-30
 *   C3 certification failed 2026-04-15
 *   C4 training ongoing 2026-05-25
 *   C5 training planned 2026-05-28
 *   C6 training done 2026-06-01
 *   C7 certification planned, tanggal hari ini, expiry hari ini + 30
 *   C8 certification planned, tanggal hari ini, expiry hari ini + 120
 */
type Fixture = {
  staff: TestActor;
  projectIds: { p1: string; p2: string; p3: string; p4: string };
  certNames: { c7: string };
};

async function createProjectFor(
  staff: TestActor,
  productIds: string[],
  body: Record<string, unknown> = {},
): Promise<string> {
  const customerId = await createCustomerFor(
    staff,
    `Customer ${crypto.randomUUID().slice(0, 8)}`,
  );
  const salesPersonId = await createSalesFor(staff);
  const response = await api("POST", "/projects", {
    cookie: staff.cookie,
    body: {
      customer_id: customerId,
      product_ids: productIds,
      sales_person_id: salesPersonId,
      ...body,
    },
  });
  expect(response.status).toBe(201);
  return (await readJson<{ id: string }>(response)).id;
}

async function postActivity(
  staff: TestActor,
  date: string,
  projectId?: string,
): Promise<void> {
  const response = await api("POST", "/activities", {
    cookie: staff.cookie,
    body: {
      type: "call",
      date,
      summary: "Aktivitas fixture laporan",
      project_id: projectId,
    },
  });
  expect(response.status).toBe(201);
}

async function postCert(
  staff: TestActor,
  body: Record<string, unknown>,
): Promise<void> {
  const response = await api("POST", "/certifications", {
    cookie: staff.cookie,
    body: { issuer: "Fixture", ...body },
  });
  expect(response.status).toBe(201);
}

async function buildFixture(): Promise<Fixture> {
  const staff = await createTestActor({ role: "staff" });
  const products = await Promise.all([
    insertProduct(),
    insertProduct(),
    insertProduct(),
    insertProduct(),
    insertProduct(),
  ]);
  await assignProducts(staff.actor.personnelId, products);
  const [a = "", b = "", c = "", d = "", e = ""] = products;

  const p1 = await createProjectFor(staff, [a, b], {
    deal_value_idr: 100_000_000,
  });
  await addStage(staff, p1, { stage: "presentation", date: "2026-05-05" });
  await addStage(staff, p1, { stage: "poc", date: "2026-05-20" });

  const p2 = await createProjectFor(staff, [c], { deal_value_idr: 50_000_000 });
  await addStage(staff, p2, { stage: "presentation", date: "2026-04-10" });
  await addStage(staff, p2, { stage: "close_won", date: "2026-05-31" });

  const p3 = await createProjectFor(staff, [d], { deal_value_idr: 30_000_000 });
  await addStage(staff, p3, { stage: "close_lost", date: "2026-06-01" });
  await postActivity(staff, "2026-05-15", p3);

  const p4 = await createProjectFor(staff, [e], {
    deal_value_idr: 20_000_000,
    poc_start: "2026-04-01",
  });
  await addStage(staff, p4, { stage: "poc", date: "2026-04-20" });

  await postActivity(staff, "2026-04-29");
  await postActivity(staff, "2026-05-04");
  await postActivity(staff, "2026-05-06");
  await postActivity(staff, "2026-06-02");

  await postCert(staff, {
    name: "C1",
    kind: "training",
    status: "done",
    date: "2026-05-10",
  });
  await postCert(staff, {
    name: "C2",
    kind: "certification",
    status: "pass",
    date: "2026-05-20",
    expiry: "2026-06-30",
  });
  await postCert(staff, {
    name: "C3",
    kind: "certification",
    status: "failed",
    date: "2026-04-15",
  });
  await postCert(staff, {
    name: "C4",
    kind: "training",
    status: "ongoing",
    date: "2026-05-25",
  });
  await postCert(staff, {
    name: "C5",
    kind: "training",
    status: "planned",
    date: "2026-05-28",
  });
  await postCert(staff, {
    name: "C6",
    kind: "training",
    status: "done",
    date: "2026-06-01",
  });
  await postCert(staff, {
    name: "C7",
    kind: "certification",
    status: "planned",
    date: jakartaToday(),
    expiry: jakartaOffset(30),
  });
  await postCert(staff, {
    name: "C8",
    kind: "certification",
    status: "planned",
    date: jakartaToday(),
    expiry: jakartaOffset(120),
  });

  return {
    staff,
    projectIds: { p1, p2, p3, p4 },
    certNames: { c7: "C7" },
  };
}

async function summary(
  staff: TestActor,
  query: string,
): Promise<ReportSummary> {
  const response = await api("GET", `/reports/summary?${query}`, {
    cookie: staff.cookie,
  });
  expect(response.status).toBe(200);
  return readJson<ReportSummary>(response);
}

describe("GET /api/reports/summary untuk satu TPS", () => {
  it("KPI bulan 2026-05 sesuai perhitungan manual", async () => {
    const { staff } = await buildFixture();
    const report = await summary(
      staff,
      `month=2026-05&tps=${staff.actor.personnelId}`,
    );

    // Projects Handled: P1 (stage Mei), P2 (close_won 31 Mei), P3 (aktivitas 15 Mei). P4 tidak.
    // Close Won: P2 = 1. Close Lost: 0 (close_lost P3 tanggal 1 Juni).
    // POC: P1 = 1 (P4 tanggal April). Bundle: P1 = 1.
    // Pipeline: P1 saja (open) = 1 project, Rp100.000.000.
    // Win Rate: 1 / (1 + 0) = 1.
    expect(report.kpi).toEqual({
      projects_handled: 3,
      close_won: 1,
      close_lost: 0,
      poc: 1,
      bundle: 1,
      pipeline_count: 1,
      pipeline_value_idr: 100_000_000,
      win_rate: 1,
    });
  });

  it("KPI bulan 2026-04 dan selisih terhadap bulan sebelumnya", async () => {
    const { staff } = await buildFixture();
    const report = await summary(
      staff,
      `month=2026-05&tps=${staff.actor.personnelId}`,
    );
    const april = await summary(
      staff,
      `month=2026-04&tps=${staff.actor.personnelId}`,
    );

    // April: Projects Handled P2 (presentation 10 Apr) dan P4 (poc 20 Apr) = 2.
    // POC = 1 (P4). Bundle = 0. Pipeline: P4 open = 1, Rp20.000.000. Win Rate kosong (0 + 0).
    expect(april.kpi).toEqual({
      projects_handled: 2,
      close_won: 0,
      close_lost: 0,
      poc: 1,
      bundle: 0,
      pipeline_count: 1,
      pipeline_value_idr: 20_000_000,
      win_rate: null,
    });
    // Selisih Mei - April: handled 3-2=1, bundle 1-0=1, pipeline value 100jt-20jt=80jt.
    // Win Rate Mei 1 dan April null, jadi selisihnya null.
    expect(report.previous_month).toBe("2026-04");
    expect(report.kpi_delta).toEqual({
      projects_handled: 1,
      close_won: 1,
      close_lost: 0,
      poc: 0,
      bundle: 1,
      pipeline_count: 0,
      pipeline_value_idr: 80_000_000,
      win_rate: null,
    });
  });

  it("bulan ALL tanpa selisih, dengan semua data scope", async () => {
    const { staff } = await buildFixture();
    const report = await summary(
      staff,
      `month=ALL&tps=${staff.actor.personnelId}`,
    );

    // Semua project non-hapus: 4. Close Won 1 (P2), Close Lost 1 (P3).
    // POC 2 (P1 dan P4). Bundle 1. Pipeline open P1 dan P4 = 2, Rp120.000.000.
    // Win Rate 1 / (1 + 1) = 0.5.
    expect(report.month).toBe("ALL");
    expect(report.previous_month).toBeNull();
    expect(report.kpi_delta).toBeNull();
    expect(report.kpi).toEqual({
      projects_handled: 4,
      close_won: 1,
      close_lost: 1,
      poc: 2,
      bundle: 1,
      pipeline_count: 2,
      pipeline_value_idr: 120_000_000,
      win_rate: 0.5,
    });
  });

  it("funnel dan breakdown per stage bulan 2026-05", async () => {
    const { staff } = await buildFixture();
    const report = await summary(
      staff,
      `month=2026-05&tps=${staff.actor.personnelId}`,
    );

    // Hitungan per stage (project yang punya event di Mei):
    // presentation = P1 (5 Mei) = 1. poc = P1 (20 Mei) = 1. close_won = P2 = 1.
    const counts = Object.fromEntries(
      report.funnel.map((item) => [item.stage, item.count]),
    );
    expect(counts).toEqual({
      presentation: 1,
      demo_solution: 0,
      sizing: 0,
      assessment: 0,
      poc: 1,
      tech_proposal: 0,
      close_won: 1,
      close_lost: 0,
    });
    expect(report.breakdown.rows).toHaveLength(1);
    expect(report.breakdown.rows[0]?.projects_handled).toBe(3);
    expect(report.breakdown.total.projects_handled).toBe(3);
    expect(report.breakdown.total.stages).toEqual(counts);
  });

  it("produktivitas per minggu: minggu yang beririsan dengan Mei, dipotong ke bulan Mei", async () => {
    const { staff } = await buildFixture();
    const report = await summary(
      staff,
      `month=2026-05&tps=${staff.actor.personnelId}`,
    );

    // Minggu mulai Senin 27 April dipotong ke 1–3 Mei. Aktivitas 29 April tidak masuk Mei.
    // 4 dan 6 Mei (minggu 4 Mei) = 2. 15 Mei (minggu 11 Mei) = 1. 2 Juni tidak masuk.
    expect(report.productivity.weeks).toEqual([
      { start: "2026-05-01", end: "2026-05-03" },
      { start: "2026-05-04", end: "2026-05-10" },
      { start: "2026-05-11", end: "2026-05-17" },
      { start: "2026-05-18", end: "2026-05-24" },
      { start: "2026-05-25", end: "2026-05-31" },
    ]);
    expect(report.productivity.series).toHaveLength(1);
    expect(report.productivity.series[0]?.counts).toEqual([0, 2, 1, 0, 0]);
  });

  it("produktivitas April memotong minggu pertama dan terakhir ke bulan April, ALL tetap minggu penuh", async () => {
    const { staff } = await buildFixture();
    const tps = staff.actor.personnelId;

    const april = await summary(staff, `month=2026-04&tps=${tps}`);
    expect(april.productivity.weeks).toEqual([
      { start: "2026-04-01", end: "2026-04-05" },
      { start: "2026-04-06", end: "2026-04-12" },
      { start: "2026-04-13", end: "2026-04-19" },
      { start: "2026-04-20", end: "2026-04-26" },
      { start: "2026-04-27", end: "2026-04-30" },
    ]);
    // Aktivitas 29 April ada di minggu terakhir April.
    expect(april.productivity.series[0]?.counts).toEqual([0, 0, 0, 0, 1]);

    const all = await summary(staff, `month=ALL&tps=${tps}`);
    expect(all.productivity.weeks).toHaveLength(12);
    for (const week of all.productivity.weeks) {
      expect(addDays(week.start, 6)).toBe(week.end);
    }
  });

  it("rekap training dan sertifikasi bulan 2026-05 dan batas tanggal bulan", async () => {
    const { staff } = await buildFixture();
    const report = await summary(
      staff,
      `month=2026-05&tps=${staff.actor.personnelId}`,
    );

    // Tanggal Mei: C1, C2, C4, C5. C3 (April) dan C6 (1 Juni) tidak masuk.
    // Training = C1, C4, C5 = 3. Certification = C2 = 1.
    // Training Planned = C5 = 1. Training Done = C1 = 1.
    // Certification Passed = C2 = 1. Ongoing = C4 = 1.
    expect(report.cert_recap.total).toMatchObject({
      training: 3,
      certification: 1,
      training_planned: 1,
      training_done: 1,
      certification_planned: 0,
      certification_passed: 1,
      certification_failed: 0,
      ongoing: 1,
    });
  });

  it("rekap sertifikasi ALL menghitung semua tanggal", async () => {
    const { staff } = await buildFixture();
    const report = await summary(
      staff,
      `month=ALL&tps=${staff.actor.personnelId}`,
    );

    // Training: C1, C4, C5, C6 = 4. Certification: C2, C3, C7, C8 = 4.
    // Training Done: C1, C6 = 2. Certification Planned: C7, C8 = 2. Failed: C3 = 1.
    expect(report.cert_recap.total).toMatchObject({
      training: 4,
      certification: 4,
      training_done: 2,
      certification_planned: 2,
      certification_failed: 1,
    });
  });

  it("panel Perlu perhatian memuat project basi, POC terlalu lama, dan sertifikasi 90 hari", async () => {
    const { staff, projectIds, certNames } = await buildFixture();
    const report = await summary(
      staff,
      `month=2026-05&tps=${staff.actor.personnelId}`,
    );

    // Basi: project open dengan Last Update lebih dari 14 hari lalu. P1 (20 Mei) dan P4 (20 Apr).
    const stale = report.attention.stale.map((item) => item.id).sort();
    expect(stale).toEqual([projectIds.p1, projectIds.p4].sort());

    // POC terlalu lama: POC aktif (P4, poc_start 1 April) dengan Aging POC lebih dari 30 hari.
    // P1 tidak punya poc_start, jadi tidak dihitung.
    expect(report.attention.poc_too_long.map((item) => item.id)).toEqual([
      projectIds.p4,
    ]);

    // Sertifikasi expired dalam 90 hari: C7 (expiry hari ini + 30) ya, C8 (+120) tidak.
    // C2 expiry 30 Juni sudah lewat, jadi tidak masuk.
    expect(report.attention.expiring_certs.map((item) => item.name)).toEqual([
      certNames.c7,
    ]);
  });

  it("bulan tidak valid dibalas 400", async () => {
    const staff = await createTestActor({ role: "staff" });

    const response = await api("GET", "/reports/summary?month=2026-13", {
      cookie: staff.cookie,
    });

    expect(response.status).toBe(400);
    const body = await readJson<ErrorBody>(response);
    expect(body.error.fields).toHaveProperty("month");
  });
});

describe("GET /api/reports/summary: batas created_at dan Management View", () => {
  it("Projects Handled memakai batas created_at Asia/Jakarta", async () => {
    const staff = await createTestActor({ role: "staff" });
    const productId = await insertProduct();
    await assignProducts(staff.actor.personnelId, [productId]);
    const lastMinuteMay = await createProjectFor(staff, [productId]);
    const firstMinuteJune = await createProjectFor(staff, [productId]);
    const db = getDb(env);
    // 2026-05-31 23:59:59 WIB
    await db
      .update(schema.projects)
      .set({ createdAt: Date.parse("2026-05-31T16:59:59.000Z") })
      .where(eq(schema.projects.id, lastMinuteMay));
    // 2026-06-01 00:00:00 WIB
    await db
      .update(schema.projects)
      .set({ createdAt: Date.parse("2026-05-31T17:00:00.000Z") })
      .where(eq(schema.projects.id, firstMinuteJune));

    const tps = staff.actor.personnelId;
    const may = await summary(staff, `month=2026-05&tps=${tps}`);
    const june = await summary(staff, `month=2026-06&tps=${tps}`);
    expect(may.kpi.projects_handled).toBe(1);
    expect(june.kpi.projects_handled).toBe(1);
  });

  it("Management View memuat personnel nonaktif hanya jika punya data di periode", async () => {
    const viewer = await createTestActor({ role: "manager" });
    const staff = await createTestActor({ role: "staff" });
    const productId = await insertProduct();
    await assignProducts(staff.actor.personnelId, [productId]);
    const projectId = await createProjectFor(staff, [productId]);
    const stage = await addStage(staff, projectId, {
      stage: "presentation",
      date: "2026-03-10",
    });
    expect(stage.ok).toBe(true);
    await setPersonnelActive(staff, false);

    const march = await summary(viewer, "month=2026-03");
    const row = march.breakdown.rows.find(
      (item) => item.personnel.id === staff.actor.personnelId,
    );
    expect(row?.personnel.active).toBe(false);
    expect(row?.projects_handled).toBe(1);
    expect(row?.stages.presentation).toBe(1);

    const february = await summary(viewer, "month=2026-02");
    expect(
      february.breakdown.rows.some(
        (item) => item.personnel.id === staff.actor.personnelId,
      ),
    ).toBe(false);
  });
});
