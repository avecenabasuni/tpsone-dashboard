import { beforeAll, describe, expect, it } from "vitest";
import type { ActivityView, ProjectView } from "../../shared/types";
import { api, type ErrorBody, readJson } from "../helpers/api";
import { createTestActor, type TestActor } from "../helpers/create-test-actor";
import {
  addStage,
  createOwnedProject,
  jakartaOffset,
  jakartaToday,
  readDetail,
} from "../helpers/project-fixtures";
import { auditRowsFor } from "../helpers/seed-data";
import { AUTH_WARMUP_TIMEOUT_MS, warmUpAuth } from "../helpers/warm-up-auth";

beforeAll(warmUpAuth, AUTH_WARMUP_TIMEOUT_MS);

function createActivity(actor: TestActor, body: Record<string, unknown>) {
  return api("POST", "/activities", { cookie: actor.cookie, body });
}

function listByProject(actor: TestActor, projectId: string) {
  return api("GET", `/activities?project=${projectId}`, {
    cookie: actor.cookie,
  });
}

/** Aktivitas staff di project miliknya. Tanggal lewat `jakartaOffset`. */
async function recordAs(
  staff: TestActor,
  project: ProjectView,
  date: string,
  summary = "Catatan",
): Promise<ActivityView> {
  const response = await createActivity(staff, {
    type: "call",
    date,
    summary,
    project_id: project.id,
  });
  expect(response.status).toBe(201);
  return readJson<ActivityView>(response);
}

describe("Last Update dan First Activity", () => {
  it("project baru memakai tanggal dibuat sebagai Last Update dan kosong untuk First Activity", async () => {
    const { project } = await createOwnedProject();

    expect(project.first_activity).toBeNull();
    expect(project.last_update).toBe(jakartaToday());
  });

  it("stage dan aktivitas project dihitung bersama", async () => {
    const { staff, project } = await createOwnedProject();

    // Aktivitas paling awal -10 hari, stage di -3, aktivitas terbaru di -1.
    await recordAs(staff, project, jakartaOffset(-10), "Telepon awal");
    const stage = await addStage(staff, project.id, {
      stage: "presentation",
      date: jakartaOffset(-3),
    });
    expect(stage.status).toBe(201);
    await recordAs(staff, project, jakartaOffset(-1), "Follow up");

    const detail = await readDetail(staff, project.id);
    expect(detail.first_activity).toBe(jakartaOffset(-10));
    expect(detail.last_update).toBe(jakartaOffset(-1));
    expect(detail.days_since_update).toBe(1);
  });

  it("aktivitas tanpa project tidak mengubah tanggal project mana pun", async () => {
    const { staff, project } = await createOwnedProject();

    const response = await createActivity(staff, {
      type: "other",
      date: jakartaOffset(-20),
      summary: "Tidak terkait project",
    });
    expect(response.status).toBe(201);

    const detail = await readDetail(staff, project.id);
    expect(detail.first_activity).toBeNull();
    expect(detail.last_update).toBe(jakartaToday());
  });

  it("menghapus aktivitas terbaru memundurkan Last Update", async () => {
    const { staff, project } = await createOwnedProject();
    await addStage(staff, project.id, {
      stage: "presentation",
      date: jakartaOffset(-3),
    });
    const latest = await recordAs(staff, project, jakartaOffset(-1));

    const removed = await api("DELETE", `/activities/${latest.id}`, {
      cookie: staff.cookie,
    });
    expect(removed.status).toBe(200);

    const detail = await readDetail(staff, project.id);
    expect(detail.last_update).toBe(jakartaOffset(-3));
  });
});

describe("POST /api/activities", () => {
  it("staff mencatat ke project milik sendiri dengan personnel dirinya sendiri", async () => {
    const { staff, project } = await createOwnedProject();

    const response = await createActivity(staff, {
      type: "demo",
      date: jakartaToday(),
      summary: "Demo ke tim customer",
      project_id: project.id,
      evidence_links: ["https://example.com/bukti"],
    });

    expect(response.status).toBe(201);
    const created = await readJson<ActivityView>(response);
    expect(created.personnel.id).toBe(staff.actor.personnelId);
    expect(created.source).toBe("manual");
    expect(created.evidence).toHaveLength(1);
    expect(created.evidence[0]?.url).toBe("https://example.com/bukti");
  });

  it("audit create mencatat URL bukti", async () => {
    const { staff, project } = await createOwnedProject();

    const response = await createActivity(staff, {
      type: "meeting",
      date: jakartaToday(),
      summary: "Meeting dengan notulen",
      project_id: project.id,
      evidence_links: ["https://example.com/notulen"],
    });

    expect(response.status).toBe(201);
    const created = await readJson<ActivityView>(response);
    const createRow = (await auditRowsFor("activity", created.id)).find(
      (row) => row.action === "create",
    );
    expect(
      JSON.parse(createRow?.changesJson ?? "{}").after.evidence_links,
    ).toEqual(["https://example.com/notulen"]);
  });

  it("staff mencatat ke project orang lain dibalas 403", async () => {
    const { project } = await createOwnedProject();
    const otherStaff = await createTestActor({ role: "staff" });

    const response = await createActivity(otherStaff, {
      type: "meeting",
      date: jakartaToday(),
      summary: "Tidak boleh",
      project_id: project.id,
    });

    expect(response.status).toBe(403);
    const list = await readJson<{ items: ActivityView[] }>(
      await listByProject(otherStaff, project.id),
    );
    expect(list.items).toHaveLength(0);
  });

  it("manager mencatat ke project siapa pun untuk personnel yang dipilih", async () => {
    const { staff, project } = await createOwnedProject();
    const manager = await createTestActor({ role: "manager" });

    const response = await createActivity(manager, {
      personnel_id: staff.actor.personnelId,
      type: "presentation",
      date: jakartaToday(),
      summary: "Presentasi oleh manager",
      project_id: project.id,
    });

    expect(response.status).toBe(201);
    const created = await readJson<ActivityView>(response);
    expect(created.personnel.id).toBe(staff.actor.personnelId);
  });

  it("manager tanpa personnel_id dibalas 400 dengan field personnel_id", async () => {
    const manager = await createTestActor({ role: "manager" });

    const response = await createActivity(manager, {
      type: "call",
      date: jakartaToday(),
      summary: "Tanpa personnel",
    });

    expect(response.status).toBe(400);
    const body = await readJson<ErrorBody>(response);
    expect(body.error.fields).toHaveProperty("personnel_id");
  });

  it("tanggal di masa depan dibalas 400 dengan field date", async () => {
    const { staff } = await createOwnedProject();

    const response = await createActivity(staff, {
      type: "call",
      date: jakartaOffset(1),
      summary: "Besok",
    });

    expect(response.status).toBe(400);
    const body = await readJson<ErrorBody>(response);
    expect(body.error.fields).toHaveProperty("date");
  });

  it("ringkasan kosong dibalas 400 dengan field summary", async () => {
    const { staff } = await createOwnedProject();

    const response = await createActivity(staff, {
      type: "call",
      date: jakartaToday(),
      summary: "   ",
    });

    expect(response.status).toBe(400);
    const body = await readJson<ErrorBody>(response);
    expect(body.error.code).toBe("validation");
    expect(body.error.fields).toHaveProperty("summary");
  });

  it("link bukti non-https dibalas 400", async () => {
    const { staff } = await createOwnedProject();

    const response = await createActivity(staff, {
      type: "email",
      date: jakartaToday(),
      summary: "Link tidak aman",
      evidence_links: ["http://example.com/bukti"],
    });

    expect(response.status).toBe(400);
    const body = await readJson<ErrorBody>(response);
    expect(body.error.code).toBe("validation");
  });

  it("tanpa session dibalas 401", async () => {
    const response = await api("POST", "/activities", {
      body: { type: "call", date: jakartaToday(), summary: "Tanpa login" },
    });

    expect(response.status).toBe(401);
  });
});

describe("PATCH dan DELETE /api/activities/:id", () => {
  it("staff lain tidak bisa mengubah atau menghapus aktivitas orang", async () => {
    const { staff, project } = await createOwnedProject();
    const activity = await recordAs(staff, project, jakartaToday());
    const otherStaff = await createTestActor({ role: "staff" });

    const patched = await api("PATCH", `/activities/${activity.id}`, {
      cookie: otherStaff.cookie,
      body: { summary: "Diubah orang lain" },
    });
    expect(patched.status).toBe(403);

    const deleted = await api("DELETE", `/activities/${activity.id}`, {
      cookie: otherStaff.cookie,
    });
    expect(deleted.status).toBe(403);
  });

  it("pemilik dan manager boleh mengubah aktivitas", async () => {
    const { staff, project } = await createOwnedProject();
    const activity = await recordAs(staff, project, jakartaToday());
    const manager = await createTestActor({ role: "manager" });

    const patched = await api("PATCH", `/activities/${activity.id}`, {
      cookie: manager.cookie,
      body: { summary: "Diperbarui manager" },
    });

    expect(patched.status).toBe(200);
    const updated = await readJson<ActivityView>(patched);
    expect(updated.summary).toBe("Diperbarui manager");
  });

  it("aktivitas yang tidak ada dibalas 404", async () => {
    const { staff } = await createOwnedProject();

    const response = await api("PATCH", "/activities/tidak-ada", {
      cookie: staff.cookie,
      body: { summary: "Tidak ada" },
    });

    expect(response.status).toBe(404);
  });
});

describe("GET /api/activities", () => {
  it("memfilter dengan rentang tanggal dan mengurutkan dari tanggal terbaru", async () => {
    const { staff, project } = await createOwnedProject();
    await recordAs(staff, project, jakartaOffset(-5), "Lama");
    await recordAs(staff, project, jakartaOffset(-2), "Baru");

    const response = await api(
      "GET",
      `/activities?project=${project.id}&from=${jakartaOffset(-3)}`,
      { cookie: staff.cookie },
    );

    expect(response.status).toBe(200);
    const body = await readJson<{ items: ActivityView[] }>(response);
    expect(body.items.map((item) => item.summary)).toEqual(["Baru"]);
  });

  it("rentang tanggal terbalik dibalas 400 dengan field to", async () => {
    const { staff } = await createOwnedProject();

    const response = await api(
      "GET",
      `/activities?from=${jakartaOffset(-1)}&to=${jakartaOffset(-5)}`,
      { cookie: staff.cookie },
    );

    expect(response.status).toBe(400);
    const body = await readJson<ErrorBody>(response);
    expect(body.error.fields).toHaveProperty("to");
  });
});
