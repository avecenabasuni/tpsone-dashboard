import { env } from "cloudflare:workers";
import { eq } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import type { ProjectListResponse, ProjectView } from "../../shared/types";
import { getDb, schema } from "../../worker/db/client";
import { api, readJson } from "../helpers/api";
import { createTestActor } from "../helpers/create-test-actor";
import {
  addStage,
  createOwnedProject,
  jakartaOffset,
  jakartaToday,
  readDetail,
} from "../helpers/project-fixtures";
import { AUTH_WARMUP_TIMEOUT_MS, warmUpAuth } from "../helpers/warm-up-auth";

beforeAll(warmUpAuth, AUTH_WARMUP_TIMEOUT_MS);

async function listProjects(
  cookie: string,
  query = "",
): Promise<ProjectListResponse> {
  const response = await api("GET", `/projects${query}`, { cookie });
  expect(response.status).toBe(200);
  return readJson<ProjectListResponse>(response);
}

describe("nilai turunan project di detail", () => {
  it("project tanpa stage: last update dari tanggal dibuat, tanpa first activity, dan tidak basi", async () => {
    const { staff, project } = await createOwnedProject();

    const detail = await readDetail(staff, project.id);

    expect(detail.first_activity).toBeNull();
    expect(detail.last_update).toBe(jakartaToday());
    expect(detail.days_since_update).toBe(0);
    expect(detail.aging_card).toBe(0);
    expect(detail.aging_poc).toBeNull();
    expect(detail.is_stale).toBe(false);
  });

  it("stage 20 hari lalu membuat project basi dengan ambang default 14", async () => {
    const { staff, project } = await createOwnedProject();
    await addStage(staff, project.id, {
      stage: "presentation",
      date: jakartaOffset(-20),
    });

    const detail = await readDetail(staff, project.id);

    expect(detail.first_activity).toBe(jakartaOffset(-20));
    expect(detail.last_update).toBe(jakartaOffset(-20));
    expect(detail.days_since_update).toBe(20);
    expect(detail.aging_card).toBe(20);
    expect(detail.is_stale).toBe(true);
  });

  it("project closed tidak pernah ditandai basi", async () => {
    const { staff, project } = await createOwnedProject();
    await addStage(staff, project.id, {
      stage: "presentation",
      date: jakartaOffset(-40),
    });
    await addStage(staff, project.id, {
      stage: "close_won",
      date: jakartaOffset(-30),
    });

    const detail = await readDetail(staff, project.id);

    // Freeze: dihitung sampai tanggal close, bukan hari ini.
    expect(detail.days_since_update).toBe(0);
    expect(detail.closed_on).toBe(jakartaOffset(-30));
    expect(detail.is_closed).toBe(true);
    expect(detail.is_stale).toBe(false);
  });

  it("project closed membekukan Aging Card, Days Since Update, dan Aging POC di tanggal close", async () => {
    const { staff, project } = await createOwnedProject({
      body: { poc_start: jakartaOffset(-50) },
    });
    await addStage(staff, project.id, {
      stage: "presentation",
      date: jakartaOffset(-40),
    });
    await addStage(staff, project.id, {
      stage: "poc",
      date: jakartaOffset(-25),
    });

    const open = await readDetail(staff, project.id);
    expect(open.closed_on).toBeNull();
    expect(open.aging_card).toBe(40);
    expect(open.days_since_update).toBe(25);
    expect(open.aging_poc).toBe(50);

    await addStage(staff, project.id, {
      stage: "close_lost",
      date: jakartaOffset(-10),
    });

    const closed = await readDetail(staff, project.id);
    expect(closed.closed_on).toBe(jakartaOffset(-10));
    expect(closed.aging_card).toBe(30);
    expect(closed.days_since_update).toBe(0);
    expect(closed.aging_poc).toBe(40);
    expect(closed.is_poc_too_long).toBe(false);
  });

  it("POC aktif yang berjalan lebih dari poc_warn_days ditandai, dihitung sampai hari ini", async () => {
    const { staff, project } = await createOwnedProject({
      body: { poc_start: jakartaOffset(-40) },
    });
    await addStage(staff, project.id, {
      stage: "poc",
      date: jakartaOffset(-2),
    });

    const detail = await readDetail(staff, project.id);

    expect(detail.aging_poc).toBe(40);
    expect(detail.is_poc_too_long).toBe(true);
  });

  it("aging POC dihitung sampai poc_end jika sudah diisi", async () => {
    const { staff, project } = await createOwnedProject({
      body: { poc_start: jakartaOffset(-40), poc_end: jakartaOffset(-35) },
    });
    await addStage(staff, project.id, {
      stage: "poc",
      date: jakartaOffset(-2),
    });

    const detail = await readDetail(staff, project.id);

    expect(detail.aging_poc).toBe(5);
    expect(detail.is_poc_too_long).toBe(false);
  });

  it("aging POC hanya berlaku saat stage poc aktif", async () => {
    const { staff, project } = await createOwnedProject({
      body: { poc_start: jakartaOffset(-60) },
    });
    await addStage(staff, project.id, {
      stage: "sizing",
      date: jakartaOffset(-1),
    });

    const detail = await readDetail(staff, project.id);

    expect(detail.aging_poc).toBe(60);
    expect(detail.is_poc_too_long).toBe(false);
  });

  it("ambang yang diubah admin langsung dipakai tanpa deploy ulang", async () => {
    const { staff, project } = await createOwnedProject();
    await addStage(staff, project.id, {
      stage: "presentation",
      date: jakartaOffset(-20),
    });
    expect((await readDetail(staff, project.id)).is_stale).toBe(true);

    const admin = await createTestActor({ role: "manager", isAdmin: true });
    const patched = await api("PATCH", "/settings", {
      cookie: admin.cookie,
      body: { stale_days: 30 },
    });
    expect(patched.status).toBe(200);

    expect((await readDetail(staff, project.id)).is_stale).toBe(false);
  });
  it("tanggal dibuat memakai tanggal Asia/Jakarta dari created_at", async () => {
    const { staff, project } = await createOwnedProject();
    const db = getDb(env);

    // 00.30 WIB 2 Mei 2026.
    await db
      .update(schema.projects)
      .set({ createdAt: Date.parse("2026-05-01T17:30:00Z") })
      .where(eq(schema.projects.id, project.id));
    expect((await readDetail(staff, project.id)).last_update).toBe(
      "2026-05-02",
    );

    // 23.30 WIB 1 Mei 2026.
    await db
      .update(schema.projects)
      .set({ createdAt: Date.parse("2026-05-01T16:30:00Z") })
      .where(eq(schema.projects.id, project.id));
    expect((await readDetail(staff, project.id)).last_update).toBe(
      "2026-05-01",
    );
  });
});

describe("GET /api/projects: filter stage dan sort stale_desc", () => {
  it("filter stage hanya mengembalikan project pada stage itu", async () => {
    const first = await createOwnedProject();
    await addStage(first.staff, first.project.id, { stage: "poc" });
    const second = await createOwnedProject({ actor: first.staff });
    await addStage(first.staff, second.project.id, { stage: "sizing" });
    await createOwnedProject({ actor: first.staff });

    const list = await listProjects(first.staff.cookie, "?stage=poc");

    expect(list.items.map((item) => item.id)).toEqual([first.project.id]);
    expect(list.total).toBe(1);
  });

  it("stage yang tidak dikenal dibalas 400", async () => {
    const { staff } = await createOwnedProject();

    const response = await api("GET", "/projects?stage=foo", {
      cookie: staff.cookie,
    });

    expect(response.status).toBe(400);
  });

  it("sort stale_desc menaruh Last Update paling lama di atas", async () => {
    const { staff, project: recent } = await createOwnedProject();
    await addStage(staff, recent.id, {
      stage: "presentation",
      date: jakartaOffset(-5),
    });
    const oldest = await createOwnedProject({ actor: staff });
    await addStage(staff, oldest.project.id, {
      stage: "presentation",
      date: jakartaOffset(-30),
    });
    const middle = await createOwnedProject({ actor: staff });
    await addStage(staff, middle.project.id, {
      stage: "presentation",
      date: jakartaOffset(-10),
    });

    const list = await listProjects(staff.cookie, "?sort=stale_desc");

    expect(list.items.map((item: ProjectView) => item.id)).toEqual([
      oldest.project.id,
      middle.project.id,
      recent.id,
    ]);
    expect(list.items[0]?.days_since_update).toBe(30);
  });

  it("sort stale_desc menaruh project open sebelum project closed", async () => {
    const { staff, project: openA } = await createOwnedProject();
    await addStage(staff, openA.id, {
      stage: "presentation",
      date: jakartaOffset(-10),
    });
    const openB = await createOwnedProject({ actor: staff });
    await addStage(staff, openB.project.id, {
      stage: "presentation",
      date: jakartaOffset(-30),
    });
    const closedC = await createOwnedProject({ actor: staff });
    await addStage(staff, closedC.project.id, {
      stage: "presentation",
      date: jakartaOffset(-70),
    });
    await addStage(staff, closedC.project.id, {
      stage: "close_lost",
      date: jakartaOffset(-60),
    });

    const list = await listProjects(staff.cookie, "?sort=stale_desc");

    expect(list.items.map((item: ProjectView) => item.id)).toEqual([
      openB.project.id,
      openA.id,
      closedC.project.id,
    ]);
  });
});
describe("GET /api/projects?status=needs_update", () => {
  it("hanya project open dengan Days Since Update di atas ambang", async () => {
    const { staff, project: a } = await createOwnedProject();
    await addStage(staff, a.id, {
      stage: "presentation",
      date: jakartaOffset(-20),
    });
    const b = await createOwnedProject({ actor: staff });
    await addStage(staff, b.project.id, {
      stage: "presentation",
      date: jakartaOffset(-14),
    });
    const c = await createOwnedProject({ actor: staff });
    await addStage(staff, c.project.id, {
      stage: "presentation",
      date: jakartaOffset(-40),
    });
    await addStage(staff, c.project.id, {
      stage: "close_won",
      date: jakartaOffset(-30),
    });
    await createOwnedProject({ actor: staff });

    const list = await listProjects(staff.cookie, "?status=needs_update");

    // B tepat di ambang 14 hari, jadi belum ikut. C sudah closed.
    expect(list.items.map((item) => item.id)).toEqual([a.id]);
    expect(list.total).toBe(1);
  });

  it("mengikuti stale_days dari settings", async () => {
    const { staff, project } = await createOwnedProject();
    await addStage(staff, project.id, {
      stage: "presentation",
      date: jakartaOffset(-20),
    });
    // Dengan ambang default 14, project ini ikut tersaring.
    expect(
      (await listProjects(staff.cookie, "?status=needs_update")).total,
    ).toBe(1);
    const admin = await createTestActor({ role: "manager", isAdmin: true });
    const patched = await api("PATCH", "/settings", {
      cookie: admin.cookie,
      body: { stale_days: 30 },
    });
    expect(patched.status).toBe(200);

    const list = await listProjects(staff.cookie, "?status=needs_update");

    expect(list.total).toBe(0);
  });

  it("status di luar daftar dibalas 400", async () => {
    const { staff } = await createOwnedProject();

    const response = await api("GET", "/projects?status=foo", {
      cookie: staff.cookie,
    });

    expect(response.status).toBe(400);
  });
});
