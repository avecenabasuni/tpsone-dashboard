import { beforeAll, describe, expect, it } from "vitest";
import type { SettingsView } from "../../shared/types";
import { api, type ErrorBody, readJson } from "../helpers/api";
import { createTestActor } from "../helpers/create-test-actor";
import { auditRowsFor } from "../helpers/seed-data";
import { AUTH_WARMUP_TIMEOUT_MS, warmUpAuth } from "../helpers/warm-up-auth";

beforeAll(warmUpAuth, AUTH_WARMUP_TIMEOUT_MS);

describe("GET /api/settings", () => {
  it("login boleh membaca ambang dan kurs USD sebagai angka (nilai seed)", async () => {
    const staff = await createTestActor({ role: "staff" });

    const response = await api("GET", "/settings", { cookie: staff.cookie });

    expect(response.status).toBe(200);
    expect(await readJson<SettingsView>(response)).toEqual({
      stale_days: 14,
      poc_warn_days: 30,
      usd_idr_rate: 16_500,
    });
  });

  it("tanpa login dibalas 401", async () => {
    const response = await api("GET", "/settings");
    expect(response.status).toBe(401);
  });
});

describe("PATCH /api/settings", () => {
  it("staff dibalas 403 dan nilai tidak berubah", async () => {
    const staff = await createTestActor({ role: "staff" });

    const response = await api("PATCH", "/settings", {
      cookie: staff.cookie,
      body: { stale_days: 60 },
    });

    expect(response.status).toBe(403);
    const current = await api("GET", "/settings", { cookie: staff.cookie });
    expect((await readJson<SettingsView>(current)).stale_days).toBe(14);
  });

  it("manager non-admin dibalas 403", async () => {
    const manager = await createTestActor({ role: "manager" });

    const response = await api("PATCH", "/settings", {
      cookie: manager.cookie,
      body: { poc_warn_days: 10 },
    });

    expect(response.status).toBe(403);
  });

  it("admin dibalas 200 dan nilai baru terbaca", async () => {
    const admin = await createTestActor({ role: "manager", isAdmin: true });

    const response = await api("PATCH", "/settings", {
      cookie: admin.cookie,
      body: { stale_days: 21, poc_warn_days: 45 },
    });

    expect(response.status).toBe(200);
    // Admin menerima bagian AI juga (default selama belum diubah).
    const expected = {
      stale_days: 21,
      poc_warn_days: 45,
      usd_idr_rate: 16_500,
      ai_model: null,
      ai_daily_limit: 50,
      ai_zdr_only: false,
    };
    expect(await readJson<SettingsView>(response)).toEqual(expected);
    const reread = await api("GET", "/settings", { cookie: admin.cookie });
    expect(await readJson<SettingsView>(reread)).toEqual(expected);
  });

  it("admin yang ber-role staff juga diizinkan", async () => {
    const admin = await createTestActor({ role: "staff", isAdmin: true });

    const response = await api("PATCH", "/settings", {
      cookie: admin.cookie,
      body: { stale_days: 7 },
    });

    expect(response.status).toBe(200);
  });

  it("nilai di luar 1 sampai 365 dibalas 400", async () => {
    const admin = await createTestActor({ role: "manager", isAdmin: true });

    const zero = await api("PATCH", "/settings", {
      cookie: admin.cookie,
      body: { stale_days: 0 },
    });
    const tooLarge = await api("PATCH", "/settings", {
      cookie: admin.cookie,
      body: { poc_warn_days: 366 },
    });

    expect(zero.status).toBe(400);
    const zeroBody = await readJson<ErrorBody>(zero);
    expect(zeroBody.error.fields).toHaveProperty("stale_days");
    expect(zeroBody.error.fields?.stale_days).toContain("perlu diupdate");
    expect(tooLarge.status).toBe(400);
    expect((await readJson<ErrorBody>(tooLarge)).error.fields).toHaveProperty(
      "poc_warn_days",
    );
  });

  it("admin mengubah kurs USD, staff langsung membaca kurs baru", async () => {
    const admin = await createTestActor({ role: "manager", isAdmin: true });
    const staff = await createTestActor({ role: "staff" });

    const response = await api("PATCH", "/settings", {
      cookie: admin.cookie,
      body: { usd_idr_rate: 16_250 },
    });
    expect(response.status).toBe(200);

    const reread = await api("GET", "/settings", { cookie: staff.cookie });
    expect((await readJson<SettingsView>(reread)).usd_idr_rate).toBe(16_250);
    const rows = await auditRowsFor("app_settings", "usd_idr_rate");
    expect(rows).toHaveLength(1);
    expect(rows[0]?.changesJson).toContain('"value":16250');
  });

  it("staff tidak bisa mengubah kurs USD (403)", async () => {
    const staff = await createTestActor({ role: "staff" });
    const response = await api("PATCH", "/settings", {
      cookie: staff.cookie,
      body: { usd_idr_rate: 15_000 },
    });
    expect(response.status).toBe(403);
  });

  it("kurs USD di luar 1.000 sampai 100.000 atau pecahan dibalas 400", async () => {
    const admin = await createTestActor({ role: "manager", isAdmin: true });
    for (const value of [999, 100_001, 16_500.5]) {
      const response = await api("PATCH", "/settings", {
        cookie: admin.cookie,
        body: { usd_idr_rate: value },
      });
      expect(response.status).toBe(400);
      expect((await readJson<ErrorBody>(response)).error.fields).toHaveProperty(
        "usd_idr_rate",
      );
    }
  });

  it("perubahan tercatat di audit_log dengan entity app_settings", async () => {
    const admin = await createTestActor({ role: "manager", isAdmin: true });

    await api("PATCH", "/settings", {
      cookie: admin.cookie,
      body: { stale_days: 30 },
    });

    const rows = await auditRowsFor("app_settings", "stale_days");
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ action: "update", source: "manual" });
    expect(rows[0]?.changesJson).toContain('"value":30');
  });
});
