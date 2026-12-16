import { env } from "cloudflare:workers";
import { beforeAll, describe, expect, it } from "vitest";
import { FIRST_TENANT_ID } from "../../shared/tenant";
import { getDb, schema } from "../../worker/db/client";
import { api, type ErrorBody, readJson } from "../helpers/api";
import { createTestActor, type TestActor } from "../helpers/create-test-actor";
import {
  addStage,
  createOwnedProject,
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

/** PATCH project dengan body apa pun, termasuk `stage_keys`. */
function patchProject(
  actor: TestActor,
  projectId: string,
  body: Record<string, unknown>,
) {
  return api("PATCH", `/projects/${projectId}`, { cookie: actor.cookie, body });
}

describe("POST /api/projects dengan stage_keys", () => {
  it("menyimpan stage bertanggal hari ini dan current_stage mengikuti urutan stage", async () => {
    const { staff, project } = await createOwnedProject({
      body: { stage_keys: ["presentation", "assessment"] },
    });

    const detail = await readDetail(staff, project.id);
    expect(detail.stages).toHaveLength(2);
    expect(detail.stages.every((row) => row.date === jakartaToday())).toBe(
      true,
    );
    expect(detail.current_stage).toBe("assessment");
    await expectCacheConsistent(staff, project.id);
  });
});

describe("PATCH /api/projects/:id dengan stage_keys", () => {
  it("menambah dan menghapus stage, dan stage yang tetap dicentang tidak berubah tanggalnya", async () => {
    const { staff, project } = await createOwnedProject({
      body: { stage_keys: ["presentation", "assessment"] },
    });
    const before = await readDetail(staff, project.id);
    await patchStage(staff, project.id, stageIdOf(before, "presentation"), {
      date: jakartaOffset(-5),
    });

    const response = await patchProject(staff, project.id, {
      stage_keys: ["presentation", "poc"],
    });

    expect(response.status).toBe(200);
    const detail = await readDetail(staff, project.id);
    const dates = Object.fromEntries(
      detail.stages.map((row) => [row.stage, row.date]),
    );
    expect(dates).toEqual({
      presentation: jakartaOffset(-5),
      poc: jakartaToday(),
    });
    expect(detail.current_stage).toBe("poc");
    await expectCacheConsistent(staff, project.id);
  });

  it("close_won dan close_lost sekaligus dibalas 400 dengan field stage_keys", async () => {
    const { staff, project } = await createOwnedProject();

    const response = await patchProject(staff, project.id, {
      stage_keys: ["close_won", "close_lost"],
    });

    expect(response.status).toBe(400);
    const body = await readJson<ErrorBody>(response);
    expect(body.error.fields).toHaveProperty("stage_keys");
  });

  it("stage non-final baru di project yang sudah ditutup dibalas 409 dan stage tidak berubah", async () => {
    const { staff, project } = await createOwnedProject();
    const closed = await addStage(staff, project.id, {
      stage: "close_lost",
      date: jakartaOffset(-1),
    });
    expect(closed.status).toBe(201);

    const response = await patchProject(staff, project.id, {
      stage_keys: ["close_lost", "poc"],
    });

    expect(response.status).toBe(409);
    const detail = await readDetail(staff, project.id);
    expect(detail.stages.map((row) => row.stage)).toEqual(["close_lost"]);
    await expectCacheConsistent(staff, project.id);
  });

  it("project tanpa stage: stage non-final dan penutup sekaligus dibalas 200 dengan current_stage penutup", async () => {
    const { staff, project } = await createOwnedProject();

    const response = await patchProject(staff, project.id, {
      stage_keys: ["poc", "close_won"],
    });

    expect(response.status).toBe(200);
    const detail = await expectCacheConsistent(staff, project.id);
    expect(detail.current_stage).toBe("close_won");
    expect(detail.is_closed).toBe(true);
  });

  it("stage_keys kosong menghapus semua stage dan is_closed kembali false", async () => {
    const { staff, project } = await createOwnedProject({
      body: { stage_keys: ["poc", "close_won"] },
    });

    const response = await patchProject(staff, project.id, { stage_keys: [] });

    expect(response.status).toBe(200);
    const detail = await expectCacheConsistent(staff, project.id);
    expect(detail.stages).toHaveLength(0);
    expect(detail.is_closed).toBe(false);
    expect(detail.current_stage).toBeNull();
  });

  it("staff lain dibalas 404 karena project di luar jangkauannya", async () => {
    const { project } = await createOwnedProject();
    const other = await createTestActor({ role: "staff" });

    const response = await patchProject(other, project.id, {
      stage_keys: ["poc"],
    });

    expect(response.status).toBe(404);
  });

  it("project yang sudah dihapus dibalas 404", async () => {
    const { staff, project } = await createOwnedProject();
    const removed = await api("DELETE", `/projects/${project.id}`, {
      cookie: staff.cookie,
    });
    expect(removed.status).toBe(200);

    const response = await patchProject(staff, project.id, {
      stage_keys: ["poc"],
    });

    expect(response.status).toBe(404);
  });

  it("audit project_stage mencatat create saat stage ditambah dan delete saat stage dilepas", async () => {
    const { staff, project } = await createOwnedProject({
      body: { stage_keys: ["poc"] },
    });
    const stageId = stageIdOf(await readDetail(staff, project.id), "poc");

    const created = await auditRowsFor("project_stage", stageId);
    expect(created.map((row) => row.action)).toEqual(["create"]);

    const response = await patchProject(staff, project.id, { stage_keys: [] });
    expect(response.status).toBe(200);

    const deleted = await auditRowsFor("project_stage", stageId);
    expect(deleted.map((row) => row.action)).toEqual(["create", "delete"]);
  });

  it("stage_keys tanpa perubahan tidak dicek ulang walaupun data lama melanggar aturan tanggal penutup", async () => {
    const { staff, project } = await createOwnedProject({
      body: { stage_keys: ["presentation"] },
    });
    // Data lama: close_won lebih awal dari presentation, ditulis langsung ke DB.
    await getDb(env)
      .insert(schema.projectStages)
      .values({
        id: crypto.randomUUID(),
        projectId: project.id,
        stage: "close_won",
        date: jakartaOffset(-10),
        createdBy: staff.actor.personnelId,
        createdAt: Date.now(),
        tenantId: FIRST_TENANT_ID,
      });

    const response = await patchProject(staff, project.id, {
      notes: "Catatan baru",
      stage_keys: ["presentation", "close_won"],
    });

    expect(response.status).toBe(200);
    const detail = await readDetail(staff, project.id);
    expect(detail.notes).toBe("Catatan baru");
    expect(detail.stages).toHaveLength(2);
  });
});
