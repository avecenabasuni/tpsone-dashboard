import { env } from "cloudflare:workers";
import { beforeAll, describe, expect, it } from "vitest";
import type { ActivityView } from "../../shared/types";
import { getDb, schema } from "../../worker/db/client";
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

/** Aktivitas staff bertipe Extra Miles (tipe seed migrasi 0016). */
async function recordAs(
  staff: TestActor,
  date: string,
  summary = "Catatan",
): Promise<ActivityView> {
  const response = await createActivity(staff, {
    type_id: "extra_miles",
    date,
    summary,
  });
  expect(response.status).toBe(201);
  return readJson<ActivityView>(response);
}

describe("pencarian aktivitas", () => {
  it("mencari sebelum limit, memperlakukan wildcard sebagai teks dan membatasi akses", async () => {
    const staff = await createTestActor({ role: "staff" });
    const other = await createTestActor({ role: "staff" });
    const match = await recordAs(
      staff,
      jakartaOffset(-2),
      "Migrasi 50%_selesai",
    );
    await recordAs(staff, jakartaToday(), "Migrasi 500 selesai");
    await recordAs(other, jakartaToday(), match.summary);
    const response = await api(
      "GET",
      "/activities?q=migrasi%2050%25_&limit=1",
      { cookie: staff.cookie },
    );
    const body = await readJson<{ items: ActivityView[] }>(response);
    expect(body.items.map((item) => item.id)).toEqual([match.id]);
    expect(
      (
        await api("GET", "/activities?q=abc&limit=201", {
          cookie: staff.cookie,
        })
      ).status,
    ).toBe(400);
  });
});

describe("aktivitas tidak terhubung ke Funnel", () => {
  it("aktivitas tidak mengubah First Activity dan Last Update project", async () => {
    const { staff, project } = await createOwnedProject();
    await addStage(staff, project.id, {
      stage: "presentation",
      date: jakartaOffset(-3),
    });

    await recordAs(staff, jakartaOffset(-10), "Lebih awal dari stage");
    await recordAs(staff, jakartaOffset(-1), "Lebih baru dari stage");

    const detail = await readDetail(staff, project.id);
    expect(detail.first_activity).toBe(jakartaOffset(-3));
    expect(detail.last_update).toBe(jakartaOffset(-3));
    expect(detail.days_since_update).toBe(3);
  });

  it("project_id yang dikirim client diabaikan, tidak ditolak", async () => {
    const { staff, project } = await createOwnedProject();

    const response = await createActivity(staff, {
      type_id: "out_of_scope",
      date: jakartaOffset(-1),
      summary: "Client lama masih mengirim project_id",
      project_id: project.id,
    });

    expect(response.status).toBe(201);
    const created = await readJson<ActivityView>(response);
    expect(created).not.toHaveProperty("project");
    const [row] = await getDb(env)
      .select({ projectId: schema.activities.projectId })
      .from(schema.activities);
    expect(row?.projectId).toBeNull();
    expect((await readDetail(staff, project.id)).last_update).toBe(
      jakartaToday(),
    );
  });
});

describe("POST /api/activities", () => {
  it("staff mencatat dengan personnel dirinya sendiri dan tipe dari master", async () => {
    const staff = await createTestActor({ role: "staff" });

    const response = await createActivity(staff, {
      type_id: "extra_miles",
      date: jakartaToday(),
      summary: "Bantu customer di luar jam kerja",
      evidence_links: ["https://example.com/bukti"],
    });

    expect(response.status).toBe(201);
    const created = await readJson<ActivityView>(response);
    expect(created.personnel.id).toBe(staff.actor.personnelId);
    expect(created.type).toEqual({ id: "extra_miles", name: "Extra Miles" });
    expect(created.source).toBe("manual");
    expect(created.evidence).toHaveLength(1);
    expect(created.evidence[0]?.url).toBe("https://example.com/bukti");
  });

  it("tipe baru hasil find-or-create langsung bisa dipakai", async () => {
    const staff = await createTestActor({ role: "staff" });
    // Tipe baru hanya ditambah Admin_Global (Req 5.6); staff yang memakainya.
    const admin = await createTestActor({ role: "staff", isAdmin: true });
    const typeResponse = await api("POST", "/activity-types", {
      cookie: admin.cookie,
      body: { name: "Mentoring Partner" },
    });
    expect(typeResponse.status).toBe(201);
    const { item } = await readJson<{ item: { id: string; name: string } }>(
      typeResponse,
    );

    const response = await createActivity(staff, {
      type_id: item.id,
      date: jakartaToday(),
      summary: "Mentoring partner baru",
    });

    expect(response.status).toBe(201);
    expect((await readJson<ActivityView>(response)).type).toEqual({
      id: item.id,
      name: "Mentoring Partner",
    });
  });

  it("type_id yang tidak ada dibalas 400 dengan field type_id", async () => {
    const staff = await createTestActor({ role: "staff" });

    const response = await createActivity(staff, {
      type_id: "tidak-ada",
      date: jakartaToday(),
      summary: "Tipe asal",
    });

    expect(response.status).toBe(400);
    const body = await readJson<ErrorBody>(response);
    expect(body.error.fields).toHaveProperty("type_id");
  });

  it("tanpa type_id dibalas 400 dengan field type_id", async () => {
    const staff = await createTestActor({ role: "staff" });

    const response = await createActivity(staff, {
      date: jakartaToday(),
      summary: "Tanpa tipe",
    });

    expect(response.status).toBe(400);
    const body = await readJson<ErrorBody>(response);
    expect(body.error.fields).toHaveProperty("type_id");
  });

  it("audit create mencatat tipe dan URL bukti", async () => {
    const staff = await createTestActor({ role: "staff" });

    const response = await createActivity(staff, {
      type_id: "meeting",
      date: jakartaToday(),
      summary: "Meeting dengan notulen",
      evidence_links: ["https://example.com/notulen"],
    });

    expect(response.status).toBe(201);
    const created = await readJson<ActivityView>(response);
    const createRow = (await auditRowsFor("activity", created.id)).find(
      (row) => row.action === "create",
    );
    const after = JSON.parse(createRow?.changesJson ?? "{}").after;
    expect(after.type_id).toBe("meeting");
    expect(after.evidence_links).toEqual(["https://example.com/notulen"]);
    expect(after).not.toHaveProperty("project_id");
  });

  it("atasan mencatat untuk bawahan yang dipilih", async () => {
    const manager = await createTestActor({ role: "manager" });
    const staff = await createTestActor({
      role: "staff",
      supervisorId: manager.actor.personnelId,
    });

    const response = await createActivity(manager, {
      personnel_id: staff.actor.personnelId,
      type_id: "presentation",
      date: jakartaToday(),
      summary: "Presentasi oleh manager",
    });

    expect(response.status).toBe(201);
    const created = await readJson<ActivityView>(response);
    expect(created.personnel.id).toBe(staff.actor.personnelId);
  });

  it("atasan memilih personnel di luar bawahannya dibalas 400 dengan field personnel_id", async () => {
    const manager = await createTestActor({ role: "manager" });
    await createTestActor({
      role: "staff",
      supervisorId: manager.actor.personnelId,
    });
    const outsider = await createTestActor({ role: "staff" });

    const response = await createActivity(manager, {
      personnel_id: outsider.actor.personnelId,
      type_id: "call",
      date: jakartaToday(),
      summary: "Personnel di luar bawahan",
    });

    expect(response.status).toBe(400);
    const body = await readJson<ErrorBody>(response);
    expect(body.error.fields).toHaveProperty("personnel_id");
  });

  it("atasan tanpa personnel_id dibalas 400 dengan field personnel_id", async () => {
    const manager = await createTestActor({ role: "manager" });
    await createTestActor({
      role: "staff",
      supervisorId: manager.actor.personnelId,
    });

    const response = await createActivity(manager, {
      type_id: "call",
      date: jakartaToday(),
      summary: "Tanpa personnel",
    });

    expect(response.status).toBe(400);
    const body = await readJson<ErrorBody>(response);
    expect(body.error.fields).toHaveProperty("personnel_id");
  });

  it("manager tanpa bawahan selalu mencatat untuk dirinya sendiri", async () => {
    const manager = await createTestActor({ role: "manager" });
    const other = await createTestActor({ role: "staff" });

    const response = await createActivity(manager, {
      personnel_id: other.actor.personnelId,
      type_id: "call",
      date: jakartaToday(),
      summary: "Tanpa bawahan",
    });

    expect(response.status).toBe(201);
    const created = await readJson<ActivityView>(response);
    expect(created.personnel.id).toBe(manager.actor.personnelId);
  });

  it("tanggal di masa depan dibalas 400 dengan field date", async () => {
    const staff = await createTestActor({ role: "staff" });

    const response = await createActivity(staff, {
      type_id: "call",
      date: jakartaOffset(1),
      summary: "Besok",
    });

    expect(response.status).toBe(400);
    const body = await readJson<ErrorBody>(response);
    expect(body.error.fields).toHaveProperty("date");
  });

  it("ringkasan kosong dibalas 400 dengan field summary", async () => {
    const staff = await createTestActor({ role: "staff" });

    const response = await createActivity(staff, {
      type_id: "call",
      date: jakartaToday(),
      summary: "   ",
    });

    expect(response.status).toBe(400);
    const body = await readJson<ErrorBody>(response);
    expect(body.error.code).toBe("validation");
    expect(body.error.fields).toHaveProperty("summary");
  });

  it("link bukti non-https dibalas 400", async () => {
    const staff = await createTestActor({ role: "staff" });

    const response = await createActivity(staff, {
      type_id: "email",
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
      body: {
        type_id: "call",
        date: jakartaToday(),
        summary: "Tanpa login",
      },
    });

    expect(response.status).toBe(401);
  });
});

describe("PATCH dan DELETE /api/activities/:id", () => {
  it("staff lain tidak bisa mengubah atau menghapus aktivitas orang", async () => {
    const staff = await createTestActor({ role: "staff" });
    const activity = await recordAs(staff, jakartaToday());
    const otherStaff = await createTestActor({ role: "staff" });

    // Aktivitas orang lain di luar jangkauan staff: tidak terlihat (404).
    const patched = await api("PATCH", `/activities/${activity.id}`, {
      cookie: otherStaff.cookie,
      body: { summary: "Diubah orang lain" },
    });
    expect(patched.status).toBe(404);

    const deleted = await api("DELETE", `/activities/${activity.id}`, {
      cookie: otherStaff.cookie,
    });
    expect(deleted.status).toBe(404);
  });

  it("pemilik dan atasan boleh mengubah aktivitas, termasuk tipenya", async () => {
    const manager = await createTestActor({ role: "manager" });
    const staff = await createTestActor({
      role: "staff",
      supervisorId: manager.actor.personnelId,
    });
    const activity = await recordAs(staff, jakartaToday());

    const patched = await api("PATCH", `/activities/${activity.id}`, {
      cookie: manager.cookie,
      body: { summary: "Diperbarui manager", type_id: "out_of_scope" },
    });

    expect(patched.status).toBe(200);
    const updated = await readJson<ActivityView>(patched);
    expect(updated.summary).toBe("Diperbarui manager");
    expect(updated.type).toEqual({ id: "out_of_scope", name: "Out of Scope" });
    const update = (await auditRowsFor("activity", activity.id)).find(
      (row) => row.action === "update",
    );
    expect(JSON.parse(update?.changesJson ?? "{}")).toMatchObject({
      before: { type_id: "extra_miles" },
      after: { type_id: "out_of_scope" },
    });
  });

  it("manager yang bukan atasan pemilik tidak bisa mengubah aktivitas", async () => {
    const staff = await createTestActor({ role: "staff" });
    const activity = await recordAs(staff, jakartaToday());
    const manager = await createTestActor({ role: "manager" });

    const patched = await api("PATCH", `/activities/${activity.id}`, {
      cookie: manager.cookie,
      body: { summary: "Bukan atasan" },
    });

    expect(patched.status).toBe(404);
    const row = await getDb(env).query.activities.findFirst({
      where: (a, { eq }) => eq(a.id, activity.id),
    });
    expect(row?.summary).toBe("Catatan");
  });

  it("mengubah ke type_id yang tidak ada dibalas 400", async () => {
    const staff = await createTestActor({ role: "staff" });
    const activity = await recordAs(staff, jakartaToday());

    const patched = await api("PATCH", `/activities/${activity.id}`, {
      cookie: staff.cookie,
      body: { type_id: "tidak-ada" },
    });

    expect(patched.status).toBe(400);
    expect((await readJson<ErrorBody>(patched)).error.fields).toHaveProperty(
      "type_id",
    );
  });

  it("aktivitas yang tidak ada dibalas 404", async () => {
    const staff = await createTestActor({ role: "staff" });

    const response = await api("PATCH", "/activities/tidak-ada", {
      cookie: staff.cookie,
      body: { summary: "Tidak ada" },
    });

    expect(response.status).toBe(404);
  });
});

describe("GET /api/activities", () => {
  it("memfilter dengan rentang tanggal dan tipe, terbaru di atas", async () => {
    const staff = await createTestActor({ role: "staff" });
    await recordAs(staff, jakartaOffset(-5), "Lama");
    await recordAs(staff, jakartaOffset(-2), "Baru");
    await createActivity(staff, {
      type_id: "call",
      date: jakartaOffset(-1),
      summary: "Telepon",
    });

    const response = await api(
      "GET",
      `/activities?tps=${staff.actor.personnelId}&type=extra_miles&from=${jakartaOffset(-3)}`,
      { cookie: staff.cookie },
    );

    expect(response.status).toBe(200);
    const body = await readJson<{ items: ActivityView[] }>(response);
    expect(body.items.map((item) => item.summary)).toEqual(["Baru"]);
  });

  it("rentang tanggal terbalik dibalas 400 dengan field to", async () => {
    const staff = await createTestActor({ role: "staff" });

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
