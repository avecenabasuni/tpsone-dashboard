import { exports } from "cloudflare:workers";
import { beforeAll, describe, expect, it } from "vitest";
import { api, type ErrorBody, ORIGIN, readJson } from "../helpers/api";
import { createTestActor } from "../helpers/create-test-actor";
import { AUTH_WARMUP_TIMEOUT_MS, warmUpAuth } from "../helpers/warm-up-auth";

// Setiap route wajib memakai `validate()`. Body, params, dan query yang tidak
// valid harus dibalas 400 dengan `error.code = "validation"`, `fields`, dan
// `requestId` (design.md, "Kontrak error").

beforeAll(warmUpAuth, AUTH_WARMUP_TIMEOUT_MS);

const SEED_MANAGER_ID = "psn_rizki_ardiansyah";

function expectValidationError(body: ErrorBody, field?: string) {
  expect(body.error.code).toBe("validation");
  expect(body.error.requestId.length).toBeGreaterThan(0);
  if (field !== undefined) {
    expect(body.error.fields).toHaveProperty(field);
  } else {
    expect(Object.keys(body.error.fields ?? {}).length).toBeGreaterThan(0);
  }
}

describe("body tidak valid pada route personnel", () => {
  it("POST /api/personnel tanpa field wajib", async () => {
    const admin = await createTestActor({ role: "staff", isAdmin: true });
    const response = await api("POST", "/personnel", {
      cookie: admin.cookie,
      body: {},
    });
    expect(response.status).toBe(400);
    expectValidationError(await readJson<ErrorBody>(response), "email");
  });

  it("POST /api/personnel dengan JSON yang rusak dibalas 400 format standar", async () => {
    const admin = await createTestActor({ role: "staff", isAdmin: true });
    const response = await exports.default.fetch(`${ORIGIN}/api/personnel`, {
      method: "POST",
      headers: {
        origin: ORIGIN,
        cookie: admin.cookie,
        "content-type": "application/json",
      },
      body: "{ ini bukan json",
    });
    expect(response.status).toBe(400);
    const body = await readJson<ErrorBody>(response);
    expect(body.error.code).toBe("validation");
    expect(body.error.requestId.length).toBeGreaterThan(0);
  });

  it("PATCH /api/personnel/:id tanpa perubahan", async () => {
    const admin = await createTestActor({ role: "staff", isAdmin: true });
    const response = await api("PATCH", `/personnel/${SEED_MANAGER_ID}`, {
      cookie: admin.cookie,
      body: {},
    });
    expect(response.status).toBe(400);
    expectValidationError(await readJson<ErrorBody>(response));
  });

  it("PATCH /api/personnel/:id dengan role tidak valid", async () => {
    const admin = await createTestActor({ role: "staff", isAdmin: true });
    const response = await api("PATCH", `/personnel/${SEED_MANAGER_ID}`, {
      cookie: admin.cookie,
      body: { role: "direktur" },
    });
    expect(response.status).toBe(400);
    expectValidationError(await readJson<ErrorBody>(response), "role");
  });

  it("GET /api/personnel dengan include_inactive yang tidak valid", async () => {
    const manager = await createTestActor({ role: "manager" });
    const response = await api("GET", "/personnel?include_inactive=yes", {
      cookie: manager.cookie,
    });
    expect(response.status).toBe(400);
    expectValidationError(
      await readJson<ErrorBody>(response),
      "include_inactive",
    );
  });

  it("PUT /api/personnel/:id/products tanpa product_ids", async () => {
    const manager = await createTestActor({ role: "manager" });
    const response = await api(
      "PUT",
      `/personnel/${SEED_MANAGER_ID}/products`,
      { cookie: manager.cookie, body: {} },
    );
    expect(response.status).toBe(400);
    expectValidationError(await readJson<ErrorBody>(response), "product_ids");
  });
});

describe("body tidak valid pada route produk dan divisi", () => {
  it("POST /api/products tanpa nama", async () => {
    const manager = await createTestActor({ role: "manager" });
    const response = await api("POST", "/products", {
      cookie: manager.cookie,
      body: {},
    });
    expect(response.status).toBe(400);
    expectValidationError(await readJson<ErrorBody>(response), "name");
  });

  it("PATCH /api/products/:id dengan warna tidak valid", async () => {
    const manager = await createTestActor({ role: "manager" });
    const created = await readJson<{ id: string }>(
      await api("POST", "/products", {
        cookie: manager.cookie,
        body: { name: "Veeam" },
      }),
    );
    const response = await api("PATCH", `/products/${created.id}`, {
      cookie: manager.cookie,
      body: { color: "merah" },
    });
    expect(response.status).toBe(400);
    expectValidationError(await readJson<ErrorBody>(response), "color");
  });

  it("GET /api/products dengan active yang tidak valid", async () => {
    const staff = await createTestActor({ role: "staff" });
    const response = await api("GET", "/products?active=2", {
      cookie: staff.cookie,
    });
    expect(response.status).toBe(400);
    expectValidationError(await readJson<ErrorBody>(response), "active");
  });

  it("POST /api/divisions tanpa field", async () => {
    const admin = await createTestActor({ role: "staff", isAdmin: true });
    const response = await api("POST", "/divisions", {
      cookie: admin.cookie,
      body: {},
    });
    expect(response.status).toBe(400);
    expectValidationError(await readJson<ErrorBody>(response), "code");
  });

  it("PATCH /api/divisions/:id tanpa field", async () => {
    const admin = await createTestActor({ role: "staff", isAdmin: true });
    const response = await api("PATCH", "/divisions/div_eri", {
      cookie: admin.cookie,
      body: {},
    });
    expect(response.status).toBe(400);
    expectValidationError(await readJson<ErrorBody>(response));
  });
});
