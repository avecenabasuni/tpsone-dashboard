import { beforeAll, describe, expect, it } from "vitest";
import type { ProjectDetailView } from "../../shared/types";
import { api, type ErrorBody, readJson } from "../helpers/api";
import { createTestActor } from "../helpers/create-test-actor";
import {
  addStage,
  createOwnedProject,
  deleteStage,
  expectCacheConsistent,
  jakartaOffset,
  jakartaToday,
  patchStage,
  readDetail,
  stageIdOf,
} from "../helpers/project-fixtures";
import { auditRowsFor } from "../helpers/seed-data";
import { AUTH_WARMUP_TIMEOUT_MS, warmUpAuth } from "../helpers/warm-up-auth";

beforeAll(warmUpAuth, AUTH_WARMUP_TIMEOUT_MS);

describe("POST /api/projects/:id/stages", () => {
  it("tanggal di masa depan dibalas 400 dengan field date", async () => {
    const { staff, project } = await createOwnedProject();

    const response = await addStage(staff, project.id, {
      stage: "presentation",
      date: jakartaOffset(1),
    });

    expect(response.status).toBe(400);
    expect((await readJson<ErrorBody>(response)).error.fields).toHaveProperty(
      "date",
    );
    expect((await readDetail(staff, project.id)).stages).toHaveLength(0);
  });

  it("tanpa tanggal memakai hari ini (Asia/Jakarta)", async () => {
    const { staff, project } = await createOwnedProject();

    const response = await addStage(staff, project.id, {
      stage: "presentation",
    });

    expect(response.status).toBe(201);
    const detail = await readJson<ProjectDetailView>(response);
    expect(detail.stages[0]?.date).toBe(jakartaToday());
  });

  it("stage duplikat dibalas 409 dengan saran mengubah tanggal", async () => {
    const { staff, project } = await createOwnedProject();
    await addStage(staff, project.id, {
      stage: "poc",
      date: jakartaOffset(-2),
    });

    const response = await addStage(staff, project.id, {
      stage: "poc",
      date: jakartaOffset(-1),
    });

    expect(response.status).toBe(409);
    const body = await readJson<ErrorBody>(response);
    expect(body.error.code).toBe("conflict");
    expect(body.error.message).toContain("Ubah tanggal");
  });

  it("Close Lost setelah Close Won dibalas 409", async () => {
    const { staff, project } = await createOwnedProject();
    await addStage(staff, project.id, { stage: "close_won" });

    const response = await addStage(staff, project.id, { stage: "close_lost" });

    expect(response.status).toBe(409);
    await expectCacheConsistent(staff, project.id);
  });

  it("Close Won setelah Close Lost dibalas 409", async () => {
    const { staff, project } = await createOwnedProject();
    await addStage(staff, project.id, { stage: "close_lost" });

    const response = await addStage(staff, project.id, { stage: "close_won" });

    expect(response.status).toBe(409);
    await expectCacheConsistent(staff, project.id);
  });

  it("stage non-final setelah project ditutup dibalas 409", async () => {
    const { staff, project } = await createOwnedProject();
    await addStage(staff, project.id, { stage: "close_lost" });

    const response = await addStage(staff, project.id, { stage: "poc" });

    expect(response.status).toBe(409);
    const detail = await expectCacheConsistent(staff, project.id);
    expect(detail.is_closed).toBe(true);
    expect(detail.stages).toHaveLength(1);
  });

  it("staff lain dibalas 404 (di luar jangkauan) dan tidak menulis apa pun", async () => {
    const { staff, project } = await createOwnedProject();
    const other = await createTestActor({ role: "staff" });

    const response = await addStage(other, project.id, { stage: "poc" });

    expect(response.status).toBe(404);
    expect((await readDetail(staff, project.id)).stages).toHaveLength(0);
  });

  it("manager yang bukan atasan pemilik tidak bisa menambah stage", async () => {
    const { staff, project } = await createOwnedProject();
    const manager = await createTestActor({ role: "manager" });

    const response = await addStage(manager, project.id, { stage: "poc" });

    expect(response.status).toBe(404);
    expect((await readDetail(staff, project.id)).stages).toHaveLength(0);
  });

  it("atasan boleh menambah stage ke project bawahan", async () => {
    const manager = await createTestActor({ role: "manager" });
    const owner = await createTestActor({
      role: "staff",
      supervisorId: manager.actor.personnelId,
    });
    const { staff, project } = await createOwnedProject({ actor: owner });

    const response = await addStage(manager, project.id, { stage: "sizing" });

    expect(response.status).toBe(201);
    expect((await expectCacheConsistent(staff, project.id)).current_stage).toBe(
      "sizing",
    );
  });

  it("stage tidak dikenal dibalas 400", async () => {
    const { staff, project } = await createOwnedProject();

    const response = await addStage(staff, project.id, { stage: "foo" });

    expect(response.status).toBe(400);
    expect((await readJson<ErrorBody>(response)).error.fields).toHaveProperty(
      "stage",
    );
  });

  it("penambahan tercatat di audit_log dengan source manual", async () => {
    const { staff, project } = await createOwnedProject();
    await addStage(staff, project.id, { stage: "presentation" });
    const stageId = stageIdOf(
      await readDetail(staff, project.id),
      "presentation",
    );

    const rows = await auditRowsFor("project_stage", stageId);

    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ action: "create", source: "manual" });
  });
});

describe("POST /api/projects/:id/stages: izin dan project terhapus", () => {
  it("tanpa session dibalas 401", async () => {
    const { staff, project } = await createOwnedProject();

    const response = await api("POST", `/projects/${project.id}/stages`, {
      body: { stage: "poc" },
    });

    expect(response.status).toBe(401);
    expect((await readDetail(staff, project.id)).stages).toHaveLength(0);
  });

  it("project yang sudah dihapus dibalas 404", async () => {
    const { staff, project } = await createOwnedProject();
    const deleted = await api("DELETE", `/projects/${project.id}`, {
      cookie: staff.cookie,
    });
    expect(deleted.status).toBe(200);

    const response = await addStage(staff, project.id, { stage: "poc" });

    expect(response.status).toBe(404);
  });
});

describe("PATCH /api/projects/:id/stages/:stageId", () => {
  it("mengubah tanggal dan menjaga cache tetap konsisten", async () => {
    const { staff, project } = await createOwnedProject();
    await addStage(staff, project.id, {
      stage: "poc",
      date: jakartaOffset(-10),
    });
    const stageId = stageIdOf(await readDetail(staff, project.id), "poc");

    const response = await patchStage(staff, project.id, stageId, {
      date: jakartaOffset(-3),
    });

    expect(response.status).toBe(200);
    const detail = await expectCacheConsistent(staff, project.id);
    expect(detail.stages[0]?.date).toBe(jakartaOffset(-3));
    const rows = await auditRowsFor("project_stage", stageId);
    expect(rows.map((row) => row.action).sort()).toEqual(["create", "update"]);
  });

  it("tanggal di masa depan dibalas 400", async () => {
    const { staff, project } = await createOwnedProject();
    await addStage(staff, project.id, { stage: "poc" });
    const stageId = stageIdOf(await readDetail(staff, project.id), "poc");

    const response = await patchStage(staff, project.id, stageId, {
      date: jakartaOffset(2),
    });

    expect(response.status).toBe(400);
    expect((await readJson<ErrorBody>(response)).error.fields).toHaveProperty(
      "date",
    );
  });

  it("stage milik project lain dibalas 404", async () => {
    const first = await createOwnedProject();
    const second = await createOwnedProject({ actor: first.staff });
    await addStage(first.staff, first.project.id, { stage: "poc" });
    const stageId = stageIdOf(
      await readDetail(first.staff, first.project.id),
      "poc",
    );

    const response = await patchStage(first.staff, second.project.id, stageId, {
      date: jakartaOffset(-1),
    });

    expect(response.status).toBe(404);
  });

  it("menghapus Close Won membuka kembali project", async () => {
    const { staff, project } = await createOwnedProject();
    await addStage(staff, project.id, {
      stage: "poc",
      date: jakartaOffset(-5),
    });
    await addStage(staff, project.id, {
      stage: "close_won",
      date: jakartaOffset(-1),
    });
    const closed = await expectCacheConsistent(staff, project.id);
    expect(closed.is_closed).toBe(true);
    const closeId = stageIdOf(closed, "close_won");

    const response = await deleteStage(staff, project.id, closeId);

    expect(response.status).toBe(200);
    const reopened = await expectCacheConsistent(staff, project.id);
    expect(reopened.is_closed).toBe(false);
    expect(reopened.current_stage).toBe("poc");
  });
});

describe("DELETE /api/projects/:id/stages/:stageId", () => {
  it("menghapus stage dan mencatat snapshot di audit", async () => {
    const { staff, project } = await createOwnedProject();
    await addStage(staff, project.id, {
      stage: "sizing",
      date: jakartaOffset(-2),
    });
    const stageId = stageIdOf(await readDetail(staff, project.id), "sizing");

    const response = await deleteStage(staff, project.id, stageId);

    expect(response.status).toBe(200);
    const detail = await expectCacheConsistent(staff, project.id);
    expect(detail.stages).toHaveLength(0);
    expect(detail.current_stage).toBeNull();
    const rows = await auditRowsFor("project_stage", stageId);
    const deleted = rows.find((row) => row.action === "delete");
    expect(deleted).toBeDefined();
    expect(deleted?.changesJson).toContain("sizing");
  });

  it("staff lain dibalas 404 (di luar jangkauan) dan stage tetap ada", async () => {
    const { staff, project } = await createOwnedProject();
    await addStage(staff, project.id, { stage: "sizing" });
    const stageId = stageIdOf(await readDetail(staff, project.id), "sizing");
    const other = await createTestActor({ role: "staff" });

    const response = await deleteStage(other, project.id, stageId);

    expect(response.status).toBe(404);
    expect((await readDetail(staff, project.id)).stages).toHaveLength(1);
  });
});

describe("current_stage dan is_closed selalu sama dengan deriveStageState", () => {
  it("konsisten setelah tambah, ubah tanggal, dan hapus berurutan", async () => {
    const { staff, project } = await createOwnedProject();
    const id = project.id;

    await addStage(staff, id, {
      stage: "presentation",
      date: jakartaOffset(-20),
    });
    await addStage(staff, id, {
      stage: "demo_solution",
      date: jakartaOffset(-10),
    });
    let detail = await expectCacheConsistent(staff, id);
    expect(detail.current_stage).toBe("demo_solution");

    await addStage(staff, id, { stage: "poc", date: jakartaOffset(-3) });
    detail = await expectCacheConsistent(staff, id);
    expect(detail.current_stage).toBe("poc");

    // Presentation dipindah ke tanggal terbaru, sehingga ia menjadi current.
    await patchStage(staff, id, stageIdOf(detail, "presentation"), {
      date: jakartaOffset(0),
    });
    detail = await expectCacheConsistent(staff, id);
    expect(detail.current_stage).toBe("presentation");

    await addStage(staff, id, { stage: "close_won", date: jakartaOffset(0) });
    detail = await expectCacheConsistent(staff, id);
    expect(detail.is_closed).toBe(true);
    expect(detail.current_stage).toBe("close_won");

    await deleteStage(staff, id, stageIdOf(detail, "close_won"));
    detail = await expectCacheConsistent(staff, id);
    expect(detail.is_closed).toBe(false);

    await deleteStage(staff, id, stageIdOf(detail, "poc"));
    detail = await expectCacheConsistent(staff, id);
    expect(detail.current_stage).toBe("presentation");
  });

  it("tanggal sama: stage dengan order tertinggi menjadi current", async () => {
    const { staff, project } = await createOwnedProject();

    await addStage(staff, project.id, {
      stage: "assessment",
      date: jakartaOffset(-4),
    });
    await addStage(staff, project.id, {
      stage: "sizing",
      date: jakartaOffset(-4),
    });

    const detail = await expectCacheConsistent(staff, project.id);
    expect(detail.current_stage).toBe("assessment");
  });

  it("Close Lost bertanggal lebih awal dari POC dibalas 409", async () => {
    const { staff, project } = await createOwnedProject();

    await addStage(staff, project.id, {
      stage: "poc",
      date: jakartaOffset(-1),
    });
    const response = await addStage(staff, project.id, {
      stage: "close_lost",
      date: jakartaOffset(-5),
    });

    expect(response.status).toBe(409);
    expect((await readJson<ErrorBody>(response)).error.code).toBe("conflict");
    const detail = await expectCacheConsistent(staff, project.id);
    expect(detail.is_closed).toBe(false);
    expect(detail.current_stage).toBe("poc");
    expect(detail.stages).toHaveLength(1);
  });

  it("Close Won bertanggal sama dengan POC diterima dan menjadi current", async () => {
    const { staff, project } = await createOwnedProject();

    await addStage(staff, project.id, {
      stage: "poc",
      date: jakartaOffset(-2),
    });
    const response = await addStage(staff, project.id, {
      stage: "close_won",
      date: jakartaOffset(-2),
    });

    expect(response.status).toBe(201);
    const detail = await expectCacheConsistent(staff, project.id);
    expect(detail.current_stage).toBe("close_won");
    expect(detail.is_closed).toBe(true);
  });

  it("ubah tanggal tidak boleh membuat stage non-final sesudah stage penutup", async () => {
    const { staff, project } = await createOwnedProject();
    await addStage(staff, project.id, {
      stage: "poc",
      date: jakartaOffset(-5),
    });
    await addStage(staff, project.id, {
      stage: "close_won",
      date: jakartaOffset(-1),
    });
    let detail = await expectCacheConsistent(staff, project.id);
    const pocId = stageIdOf(detail, "poc");
    const closeId = stageIdOf(detail, "close_won");
    const unchanged = [
      { stage: "close_won", date: jakartaOffset(-1) },
      { stage: "poc", date: jakartaOffset(-5) },
    ];
    const stageDates = (view: ProjectDetailView) =>
      view.stages.map(({ stage, date }) => ({ stage, date }));

    const pocLater = await patchStage(staff, project.id, pocId, {
      date: jakartaOffset(0),
    });
    expect(pocLater.status).toBe(409);
    detail = await expectCacheConsistent(staff, project.id);
    expect(stageDates(detail)).toEqual(unchanged);

    const closeEarlier = await patchStage(staff, project.id, closeId, {
      date: jakartaOffset(-6),
    });
    expect(closeEarlier.status).toBe(409);
    detail = await expectCacheConsistent(staff, project.id);
    expect(stageDates(detail)).toEqual(unchanged);

    const pocSameDay = await patchStage(staff, project.id, pocId, {
      date: jakartaOffset(-1),
    });
    expect(pocSameDay.status).toBe(200);
    detail = await expectCacheConsistent(staff, project.id);
    expect(detail.current_stage).toBe("close_won");
  });

  it("detail mengurutkan stage dari tanggal terbaru", async () => {
    const { staff, project } = await createOwnedProject();
    await addStage(staff, project.id, {
      stage: "presentation",
      date: jakartaOffset(-9),
    });
    await addStage(staff, project.id, {
      stage: "poc",
      date: jakartaOffset(-1),
    });
    await addStage(staff, project.id, {
      stage: "sizing",
      date: jakartaOffset(-4),
    });

    const detail = await readDetail(staff, project.id);

    expect(detail.stages.map((row) => row.stage)).toEqual([
      "poc",
      "sizing",
      "presentation",
    ]);
  });
});
