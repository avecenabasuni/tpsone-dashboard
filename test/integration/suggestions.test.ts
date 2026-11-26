// Kotak saran (Task 13.6, Requirement 16).
import { beforeAll, describe, expect, it } from "vitest";
import type { SuggestionView } from "../../shared/types";
import { api, type ErrorBody, readJson } from "../helpers/api";
import { createTestActor } from "../helpers/create-test-actor";
import { auditRowsFor } from "../helpers/seed-data";
import { AUTH_WARMUP_TIMEOUT_MS, warmUpAuth } from "../helpers/warm-up-auth";

beforeAll(warmUpAuth, AUTH_WARMUP_TIMEOUT_MS);

async function postSuggestion(
  cookie: string,
  body: { title: string; body: string },
): Promise<Response> {
  return api("POST", "/suggestions", { cookie, body });
}

async function createSuggestion(
  cookie: string,
  title = "Tambah ekspor CSV",
): Promise<string> {
  const response = await postSuggestion(cookie, {
    title,
    body: "Supaya laporan bulanan bisa dibuka di Excel.",
  });
  expect(response.status).toBe(201);
  return (await readJson<{ id: string }>(response)).id;
}

describe("POST /api/suggestions", () => {
  it("staff, manager, dan admin bisa mengirim; pengirim dari session dan status new, tercatat di audit", async () => {
    const staff = await createTestActor({ role: "staff" });
    const manager = await createTestActor({ role: "manager" });
    const admin = await createTestActor({ role: "staff", isAdmin: true });

    for (const person of [staff, manager, admin]) {
      const response = await postSuggestion(person.cookie, {
        title: "  Filter per produk  ",
        body: "  Tolong tambahkan filter produk di Funnel.  ",
      });
      expect(response.status).toBe(201);
      const { id } = await readJson<{ id: string }>(response);

      const audits = await auditRowsFor("suggestion", id);
      expect(audits).toHaveLength(1);
      expect(audits[0]).toMatchObject({
        action: "create",
        source: "manual",
        actorPersonnelId: person.actor.personnelId,
      });
    }

    const list = await readJson<SuggestionView[]>(
      await api("GET", "/suggestions", { cookie: admin.cookie }),
    );
    const fromStaff = list.find((s) => s.author.id === staff.actor.personnelId);
    expect(fromStaff).toMatchObject({
      title: "Filter per produk",
      body: "Tolong tambahkan filter produk di Funnel.",
      status: "new",
      author: { full_name: staff.actor.fullName },
    });
  });

  it("judul atau isi kosong, atau melebihi batas, ditolak 400 per field", async () => {
    const staff = await createTestActor({ role: "staff" });
    const cases = [
      { body: { title: "   ", body: "Isi" }, field: "title" },
      { body: { title: "Judul", body: "" }, field: "body" },
      { body: { title: "x".repeat(121), body: "Isi" }, field: "title" },
      { body: { title: "Judul", body: "x".repeat(2001) }, field: "body" },
    ];
    for (const { body, field } of cases) {
      const response = await postSuggestion(staff.cookie, body);
      expect(response.status).toBe(400);
      const error = await readJson<ErrorBody>(response);
      expect(error.error.fields?.[field]).toBeDefined();
    }
  });

  it("tanpa session dibalas 401", async () => {
    const response = await api("POST", "/suggestions", {
      body: { title: "Judul", body: "Isi" },
    });
    expect(response.status).toBe(401);
  });
});

describe("GET /api/suggestions", () => {
  it("staff dan manager non-admin ditolak 403", async () => {
    const staff = await createTestActor({ role: "staff" });
    const manager = await createTestActor({ role: "manager" });
    for (const person of [staff, manager]) {
      const response = await api("GET", "/suggestions", {
        cookie: person.cookie,
      });
      expect(response.status).toBe(403);
    }
  });

  it("admin melihat saran terbaru dulu dan bisa memfilter status", async () => {
    const staff = await createTestActor({ role: "staff" });
    const admin = await createTestActor({ role: "manager", isAdmin: true });
    const first = await createSuggestion(staff.cookie, "Saran pertama");
    const second = await createSuggestion(staff.cookie, "Saran kedua");

    const patch = await api("PATCH", `/suggestions/${first}`, {
      cookie: admin.cookie,
      body: { status: "implemented", implemented_version: "1.0.0" },
    });
    expect(patch.status).toBe(200);

    const all = await readJson<SuggestionView[]>(
      await api("GET", "/suggestions", { cookie: admin.cookie }),
    );
    const ids = all.map((s) => s.id);
    expect(ids).toContain(first);
    expect(ids).toContain(second);
    expect(ids.indexOf(second)).toBeLessThan(ids.indexOf(first));

    const implemented = await readJson<SuggestionView[]>(
      await api("GET", "/suggestions?status=implemented", {
        cookie: admin.cookie,
      }),
    );
    expect(implemented.every((s) => s.status === "implemented")).toBe(true);
    expect(implemented.map((s) => s.id)).toContain(first);
    expect(implemented.map((s) => s.id)).not.toContain(second);
  });

  it("status filter yang tidak dikenal ditolak 400", async () => {
    const admin = await createTestActor({ role: "staff", isAdmin: true });
    const response = await api("GET", "/suggestions?status=done", {
      cookie: admin.cookie,
    });
    expect(response.status).toBe(400);
  });
});

describe("PATCH /api/suggestions/:id", () => {
  it("admin mengubah status; audit mencatat status sebelum dan sesudah", async () => {
    const staff = await createTestActor({ role: "staff" });
    const admin = await createTestActor({ role: "staff", isAdmin: true });
    const id = await createSuggestion(staff.cookie);

    const response = await api("PATCH", `/suggestions/${id}`, {
      cookie: admin.cookie,
      body: { status: "in_review" },
    });
    expect(response.status).toBe(200);
    expect(await readJson<SuggestionView>(response)).toMatchObject({
      id,
      status: "in_review",
    });

    const updates = (await auditRowsFor("suggestion", id)).filter(
      (row) => row.action === "update",
    );
    expect(updates).toHaveLength(1);
    expect(updates[0]?.actorPersonnelId).toBe(admin.actor.personnelId);
    expect(JSON.parse(updates[0]?.changesJson ?? "{}")).toEqual({
      before: { status: "new", implemented_version: null },
      after: { status: "in_review", implemented_version: null },
    });
  });

  it("status implemented wajib menyertakan versi yang dikenal", async () => {
    const staff = await createTestActor({ role: "staff" });
    const admin = await createTestActor({ role: "staff", isAdmin: true });
    const id = await createSuggestion(staff.cookie);

    const missing = await api("PATCH", `/suggestions/${id}`, {
      cookie: admin.cookie,
      body: { status: "implemented" },
    });
    expect(missing.status).toBe(400);
    const missingError = await readJson<ErrorBody>(missing);
    expect(missingError.error.fields?.implemented_version).toBeDefined();

    const unknown = await api("PATCH", `/suggestions/${id}`, {
      cookie: admin.cookie,
      body: { status: "implemented", implemented_version: "9.9.9" },
    });
    expect(unknown.status).toBe(400);
  });

  it("versi tersimpan saat implemented dan dikosongkan saat status lain", async () => {
    const staff = await createTestActor({ role: "staff" });
    const admin = await createTestActor({ role: "staff", isAdmin: true });
    const id = await createSuggestion(staff.cookie);

    const implemented = await api("PATCH", `/suggestions/${id}`, {
      cookie: admin.cookie,
      body: { status: "implemented", implemented_version: "1.0.0" },
    });
    expect(implemented.status).toBe(200);
    expect(
      (await readJson<SuggestionView>(implemented)).implemented_version,
    ).toBe("1.0.0");

    const afterImplemented = (await auditRowsFor("suggestion", id)).filter(
      (row) => row.action === "update",
    );
    const lastAudit = afterImplemented[afterImplemented.length - 1];
    expect(JSON.parse(lastAudit?.changesJson ?? "{}").after).toEqual({
      status: "implemented",
      implemented_version: "1.0.0",
    });

    const review = await api("PATCH", `/suggestions/${id}`, {
      cookie: admin.cookie,
      body: { status: "in_review" },
    });
    expect(review.status).toBe(200);
    expect(
      (await readJson<SuggestionView>(review)).implemented_version,
    ).toBeNull();
  });

  it("status yang sama tidak menulis audit baru", async () => {
    const staff = await createTestActor({ role: "staff" });
    const admin = await createTestActor({ role: "staff", isAdmin: true });
    const id = await createSuggestion(staff.cookie);

    const response = await api("PATCH", `/suggestions/${id}`, {
      cookie: admin.cookie,
      body: { status: "new" },
    });
    expect(response.status).toBe(200);
    const updates = (await auditRowsFor("suggestion", id)).filter(
      (row) => row.action === "update",
    );
    expect(updates).toHaveLength(0);
  });

  it("non-admin ditolak 403 dan status tidak berubah", async () => {
    const staff = await createTestActor({ role: "staff" });
    const manager = await createTestActor({ role: "manager" });
    const admin = await createTestActor({ role: "staff", isAdmin: true });
    const id = await createSuggestion(staff.cookie);

    for (const person of [staff, manager]) {
      const response = await api("PATCH", `/suggestions/${id}`, {
        cookie: person.cookie,
        body: { status: "rejected" },
      });
      expect(response.status).toBe(403);
    }
    const list = await readJson<SuggestionView[]>(
      await api("GET", "/suggestions", { cookie: admin.cookie }),
    );
    expect(list.find((s) => s.id === id)?.status).toBe("new");
  });

  it("id tidak dikenal 404, status tidak dikenal 400", async () => {
    const staff = await createTestActor({ role: "staff" });
    const admin = await createTestActor({ role: "staff", isAdmin: true });
    const missing = await api("PATCH", "/suggestions/tidak-ada", {
      cookie: admin.cookie,
      body: { status: "rejected" },
    });
    expect(missing.status).toBe(404);

    const id = await createSuggestion(staff.cookie);
    const invalid = await api("PATCH", `/suggestions/${id}`, {
      cookie: admin.cookie,
      body: { status: "done" },
    });
    expect(invalid.status).toBe(400);
  });
});

describe("GET /api/suggestions/implemented", () => {
  it("semua login melihat saran implemented dengan versi, hanya id, judul, dan versi", async () => {
    const staff = await createTestActor({ role: "staff" });
    const admin = await createTestActor({ role: "staff", isAdmin: true });
    const done = await createSuggestion(staff.cookie, "Sudah diterapkan");
    const reviewed = await createSuggestion(staff.cookie, "Sedang ditinjau");
    const fresh = await createSuggestion(staff.cookie, "Masih baru");
    const reverted = await createSuggestion(staff.cookie, "Batal diterapkan");

    for (const [id, body] of [
      [done, { status: "implemented", implemented_version: "1.0.0" }],
      [reviewed, { status: "in_review" }],
      [reverted, { status: "implemented", implemented_version: "1.0.0" }],
      [reverted, { status: "rejected" }],
    ] as const) {
      const response = await api("PATCH", `/suggestions/${id}`, {
        cookie: admin.cookie,
        body,
      });
      expect(response.status).toBe(200);
    }

    const response = await api("GET", "/suggestions/implemented", {
      cookie: staff.cookie,
    });
    expect(response.status).toBe(200);
    const items =
      await readJson<
        { id: string; title: string; implemented_version: string }[]
      >(response);

    const ids = items.map((item) => item.id);
    expect(ids).toContain(done);
    expect(ids).not.toContain(reviewed);
    expect(ids).not.toContain(fresh);
    expect(ids).not.toContain(reverted);
    expect(items.find((item) => item.id === done)).toEqual({
      id: done,
      title: "Sudah diterapkan",
      implemented_version: "1.0.0",
    });

    const all = await readJson<SuggestionView[]>(
      await api("GET", "/suggestions", { cookie: admin.cookie }),
    );
    for (const item of items) {
      expect(Object.keys(item).sort()).toEqual([
        "id",
        "implemented_version",
        "title",
      ]);
      const full = all.find((s) => s.id === item.id);
      expect(full?.status).toBe("implemented");
      expect(full?.implemented_version).toBe(item.implemented_version);
    }
  });

  it("tanpa session dibalas 401", async () => {
    const response = await api("GET", "/suggestions/implemented");
    expect(response.status).toBe(401);
  });
});
