import { beforeAll, describe, expect, it } from "vitest";
import type { DivisionView } from "../../shared/types";
import { api, type ErrorBody, readJson } from "../helpers/api";
import { createTestActor } from "../helpers/create-test-actor";
import { auditRowsFor } from "../helpers/seed-data";
import { AUTH_WARMUP_TIMEOUT_MS, warmUpAuth } from "../helpers/warm-up-auth";

beforeAll(warmUpAuth, AUTH_WARMUP_TIMEOUT_MS);

describe("GET /api/divisions", () => {
  it("dapat dibaca semua personnel yang login, berisi lima divisi seed", async () => {
    const staff = await createTestActor({ role: "staff" });

    const response = await api("GET", "/divisions", { cookie: staff.cookie });

    expect(response.status).toBe(200);
    const codes = (await readJson<DivisionView[]>(response)).map((d) => d.code);
    expect(codes).toEqual(["CI", "CME", "ERI", "FSI", "ISD"]);
  });

  it("tanpa session dibalas 401", async () => {
    const response = await api("GET", "/divisions");
    expect(response.status).toBe(401);
  });
});

describe("POST /api/divisions", () => {
  it("non-admin, termasuk manager, ditolak 403", async () => {
    const staff = await createTestActor({ role: "staff" });
    const manager = await createTestActor({ role: "manager" });

    for (const person of [staff, manager]) {
      const response = await api("POST", "/divisions", {
        cookie: person.cookie,
        body: { code: "PM", name: "Pemasaran" },
      });
      expect(response.status).toBe(403);
    }
  });

  it("admin membuat divisi, kode dinormalisasi ke huruf besar", async () => {
    const admin = await createTestActor({ role: "staff", isAdmin: true });

    const response = await api("POST", "/divisions", {
      cookie: admin.cookie,
      body: { code: " pm ", name: "Pemasaran" },
    });

    expect(response.status).toBe(201);
    const created = await readJson<DivisionView>(response);
    expect(created).toMatchObject({
      code: "PM",
      name: "Pemasaran",
      active: true,
    });
    const rows = await auditRowsFor("division", created.id);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      action: "create",
      source: "manual",
      actorPersonnelId: admin.actor.personnelId,
    });
  });

  it("kode yang sudah dipakai dibalas 409 dengan fields.code", async () => {
    const admin = await createTestActor({ role: "staff", isAdmin: true });

    const response = await api("POST", "/divisions", {
      cookie: admin.cookie,
      body: { code: "eri", name: "Duplikat" },
    });

    expect(response.status).toBe(409);
    const body = await readJson<ErrorBody>(response);
    expect(body.error.code).toBe("conflict");
    expect(body.error.fields).toHaveProperty("code");
  });

  it("kode dengan simbol dibalas 400 dengan fields", async () => {
    const admin = await createTestActor({ role: "staff", isAdmin: true });

    const response = await api("POST", "/divisions", {
      cookie: admin.cookie,
      body: { code: "ERI-X", name: "Salah" },
    });

    expect(response.status).toBe(400);
    const body = await readJson<ErrorBody>(response);
    expect(body.error.code).toBe("validation");
    expect(body.error.fields).toHaveProperty("code");
  });
});

describe("PATCH /api/divisions/:id", () => {
  it("non-admin ditolak 403", async () => {
    const manager = await createTestActor({ role: "manager" });
    const divisions = await readJson<DivisionView[]>(
      await api("GET", "/divisions", { cookie: manager.cookie }),
    );
    const eri = divisions.find((d) => d.code === "ERI");

    const response = await api("PATCH", `/divisions/${eri?.id}`, {
      cookie: manager.cookie,
      body: { name: "Baru" },
    });

    expect(response.status).toBe(403);
  });

  it("admin mengubah nama dan status aktif", async () => {
    const admin = await createTestActor({ role: "staff", isAdmin: true });
    const divisions = await readJson<DivisionView[]>(
      await api("GET", "/divisions", { cookie: admin.cookie }),
    );
    const cme = divisions.find((d) => d.code === "CME");

    const response = await api("PATCH", `/divisions/${cme?.id}`, {
      cookie: admin.cookie,
      body: { name: "Customer Mgmt", active: false },
    });

    expect(response.status).toBe(200);
    expect(await readJson<DivisionView>(response)).toMatchObject({
      id: cme?.id,
      code: "CME",
      name: "Customer Mgmt",
      active: false,
    });
    const rows = await auditRowsFor("division", cme?.id ?? "");
    expect(rows.map((row) => row.action)).toEqual(["update"]);
    expect(JSON.parse(rows[0]?.changesJson ?? "{}")).toEqual({
      before: { name: "CME", active: true },
      after: { name: "Customer Mgmt", active: false },
    });
  });

  it("kode yang bentrok dengan divisi lain dibalas 409", async () => {
    const admin = await createTestActor({ role: "staff", isAdmin: true });
    const divisions = await readJson<DivisionView[]>(
      await api("GET", "/divisions", { cookie: admin.cookie }),
    );
    const ci = divisions.find((d) => d.code === "CI");

    const response = await api("PATCH", `/divisions/${ci?.id}`, {
      cookie: admin.cookie,
      body: { code: "ISD" },
    });

    expect(response.status).toBe(409);
    expect((await readJson<ErrorBody>(response)).error.fields).toHaveProperty(
      "code",
    );
  });

  it("divisi tidak ditemukan dibalas 404", async () => {
    const admin = await createTestActor({ role: "staff", isAdmin: true });
    const response = await api("PATCH", "/divisions/div_tidak_ada", {
      cookie: admin.cookie,
      body: { name: "Baru" },
    });
    expect(response.status).toBe(404);
  });
});
