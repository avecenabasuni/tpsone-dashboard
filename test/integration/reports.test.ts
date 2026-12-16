import { env } from "cloudflare:workers";
import { eq } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import { addDays } from "../../shared/dates";
import type { ReportSummary } from "../../shared/types";
import { getDb, schema } from "../../worker/db/client";
import { reportSummary } from "../../worker/services/reports";
import { api, type ErrorBody, readJson } from "../helpers/api";
import { countingDb } from "../helpers/counting-db";
import {
  createTestActor,
  setPersonnelActive,
  type TestActor,
} from "../helpers/create-test-actor";
import { addStage } from "../helpers/project-fixtures";
import { buildFixture, createProjectFor } from "../helpers/report-fixture";
import { assignProducts, insertProduct } from "../helpers/seed-data";
import { firstTenantScope, orgScopeFor } from "../helpers/service-ctx";
import { AUTH_WARMUP_TIMEOUT_MS, warmUpAuth } from "../helpers/warm-up-auth";

beforeAll(warmUpAuth, AUTH_WARMUP_TIMEOUT_MS);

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

    // Projects Handled: P1 (stage Mei) dan P2 (close_won 31 Mei). P3 tidak
    // (stage-nya 1 Juni; aktivitas tidak terhubung ke project). P4 tidak.
    // Close Won: P2 = 1. Close Lost: 0 (close_lost P3 tanggal 1 Juni).
    // POC: P1 = 1 (P4 tanggal April). Bundle: P1 = 1.
    // Pipeline: P1 saja (open) = 1 project, US$100.000.000.
    // Win Rate: 1 / (1 + 0) = 1.
    expect(report.kpi).toEqual({
      projects_handled: 2,
      close_won: 1,
      close_lost: 0,
      poc: 1,
      bundle: 1,
      pipeline_count: 1,
      pipeline_value_idr: 0,
      pipeline_value_usd: 100_000_000,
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
    // POC = 1 (P4). Bundle = 0. Pipeline: P4 open = 1, US$20.000.000. Win Rate kosong (0 + 0).
    expect(april.kpi).toEqual({
      projects_handled: 2,
      close_won: 0,
      close_lost: 0,
      poc: 1,
      bundle: 0,
      pipeline_count: 1,
      pipeline_value_idr: 0,
      pipeline_value_usd: 20_000_000,
      win_rate: null,
    });
    // Selisih Mei - April: handled 2-2=0, bundle 1-0=1, pipeline value 100jt-20jt=80jt.
    // Win Rate Mei 1 dan April null, jadi selisihnya null.
    expect(report.previous_month).toBe("2026-04");
    expect(report.kpi_delta).toEqual({
      projects_handled: 0,
      close_won: 1,
      close_lost: 0,
      poc: 0,
      bundle: 1,
      pipeline_count: 0,
      pipeline_value_idr: 0,
      pipeline_value_usd: 80_000_000,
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
    // POC 2 (P1 dan P4). Bundle 1. Pipeline open P1 dan P4 = 2, US$120.000.000.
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
      pipeline_value_idr: 0,
      pipeline_value_usd: 120_000_000,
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
    expect(report.breakdown.rows[0]?.projects_handled).toBe(2);
    expect(report.breakdown.total.projects_handled).toBe(2);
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

  it("Perlu diupdate diurutkan dari yang paling lama dan membawa owner_id", async () => {
    const viewer = await createTestActor({ role: "manager" });
    const staffA = await createTestActor({
      role: "staff",
      supervisorId: viewer.actor.personnelId,
    });
    const staffB = await createTestActor({
      role: "staff",
      supervisorId: viewer.actor.personnelId,
    });
    const productA = await insertProduct();
    const productB = await insertProduct();
    await assignProducts(staffA.actor.personnelId, [productA]);
    await assignProducts(staffB.actor.personnelId, [productB]);

    // Tiga project basi dengan Last Update berbeda. Urutan yang diharapkan:
    // januari (paling lama), februari, maret.
    const march = await createProjectFor(staffA, [productA]);
    await addStage(staffA, march, {
      stage: "presentation",
      date: "2026-03-01",
    });
    const january = await createProjectFor(staffB, [productB]);
    await addStage(staffB, january, {
      stage: "presentation",
      date: "2026-01-10",
    });
    const february = await createProjectFor(staffA, [productA]);
    await addStage(staffA, february, {
      stage: "presentation",
      date: "2026-02-15",
    });
    const owners = new Map([
      [march, staffA.actor.personnelId],
      [january, staffB.actor.personnelId],
      [february, staffA.actor.personnelId],
    ]);

    const report = await summary(viewer, "month=ALL");
    const stale = report.attention.stale;
    for (let index = 1; index < stale.length; index++) {
      expect(stale[index - 1]?.days ?? 0).toBeGreaterThanOrEqual(
        stale[index]?.days ?? 0,
      );
    }
    const mine = stale.filter((item) => owners.has(item.id));
    expect(mine.map((item) => item.id)).toEqual([january, february, march]);
    for (const item of mine) {
      expect(item.owner_id).toBe(owners.get(item.id));
    }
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
    const staff = await createTestActor({
      role: "staff",
      supervisorId: viewer.actor.personnelId,
    });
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

/**
 * Batas query D1 per laporan (Task 13.3). `reportSummary` membaca settings
 * (satu query) lalu satu `db.batch()` (dihitung satu). Dihitung dengan
 * `countingDb`, untuk tampilan Management View (tanpa filter TPS).
 */
const REPORT_QUERIES_MAX = 2;

describe("jumlah query D1 reportSummary (Task 13.3)", () => {
  it.each(["ALL", "2026-05"])(
    "Management View bulan %s memakai ≤ REPORT_QUERIES_MAX query",
    async (month) => {
      const { staff } = await buildFixture();
      const counter = countingDb();
      await reportSummary(
        {
          db: counter.db,
          actor: staff.actor,
          source: "manual",
          now: Date.parse("2026-05-31T17:30:00Z"),
          tenants: firstTenantScope(),
          org: orgScopeFor(staff.actor),
        },
        { month },
      );
      expect(counter.count()).toBeLessThanOrEqual(REPORT_QUERIES_MAX);
    },
  );
});
