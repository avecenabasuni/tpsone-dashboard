import { env } from "cloudflare:workers";
import { beforeAll, describe, expect, it } from "vitest";
import type { ProductView } from "../../shared/types";
import { getDb, schema } from "../../worker/db/client";
import { api, type ErrorBody, readJson } from "../helpers/api";
import { createTestActor } from "../helpers/create-test-actor";
import {
  assignProducts,
  auditRowsFor,
  insertProduct,
} from "../helpers/seed-data";
import { insertTenant } from "../helpers/tenant-fixtures";
import { AUTH_WARMUP_TIMEOUT_MS, warmUpAuth } from "../helpers/warm-up-auth";

beforeAll(warmUpAuth, AUTH_WARMUP_TIMEOUT_MS);

const DEFAULT_COLOR = "#64748b";

describe("GET /api/products", () => {
  it("dapat dibaca semua personnel yang login, urut nama", async () => {
    const staff = await createTestActor({ role: "staff" });
    await insertProduct({ name: "Zeta" });
    await insertProduct({ name: "Alfa" });

    const response = await api("GET", "/products", { cookie: staff.cookie });

    expect(response.status).toBe(200);
    const names = (await readJson<ProductView[]>(response)).map((p) => p.name);
    expect(names).toEqual(["Alfa", "Zeta"]);
  });

  it("?active=1 menyembunyikan produk nonaktif, tanpa parameter menampilkan semua", async () => {
    const staff = await createTestActor({ role: "staff" });
    await insertProduct({ name: "Aktif" });
    await insertProduct({ name: "Nonaktif", active: false });

    const onlyActive = await readJson<ProductView[]>(
      await api("GET", "/products?active=1", { cookie: staff.cookie }),
    );
    const all = await readJson<ProductView[]>(
      await api("GET", "/products", { cookie: staff.cookie }),
    );

    expect(onlyActive.map((p) => p.name)).toEqual(["Aktif"]);
    expect(all.map((p) => p.name)).toEqual(["Aktif", "Nonaktif"]);
  });

  it("tanpa session dibalas 401", async () => {
    const response = await api("GET", "/products");
    expect(response.status).toBe(401);
  });

  it("parameter active yang tidak valid dibalas 400 dengan fields", async () => {
    const staff = await createTestActor({ role: "staff" });
    const response = await api("GET", "/products?active=ya", {
      cookie: staff.cookie,
    });
    expect(response.status).toBe(400);
    const body = await readJson<ErrorBody>(response);
    expect(body.error.code).toBe("validation");
    expect(body.error.fields).toHaveProperty("active");
  });
});

describe("POST /api/products", () => {
  it("staff Anggota tim boleh menambah produk ke katalog timnya", async () => {
    const staff = await createTestActor({ role: "staff" });
    const name = `Produk Staff ${crypto.randomUUID().slice(0, 8)}`;

    const response = await api("POST", "/products", {
      cookie: staff.cookie,
      body: { name },
    });

    expect(response.status).toBe(201);
    const created = await readJson<ProductView>(response);
    expect(created.name).toBe(name);
    expect(created.active).toBe(true);
  });

  it("manager membuat produk dengan warna default dan aktif", async () => {
    const manager = await createTestActor({ role: "manager" });

    const response = await api("POST", "/products", {
      cookie: manager.cookie,
      body: { name: "Veeam" },
    });

    expect(response.status).toBe(201);
    const body = await readJson<ProductView>(response);
    expect(body).toMatchObject({
      name: "Veeam",
      color: DEFAULT_COLOR,
      active: true,
    });
    expect(body.id.length).toBeGreaterThan(0);
  });

  it("admin membuat produk, nama dirapikan dan warna dinormalisasi ke huruf kecil", async () => {
    const admin = await createTestActor({ role: "staff", isAdmin: true });

    const response = await api("POST", "/products", {
      cookie: admin.cookie,
      body: { name: "  Trellix  ", color: "#ABCDEF" },
    });

    expect(response.status).toBe(201);
    expect(await readJson<ProductView>(response)).toMatchObject({
      name: "Trellix",
      color: "#abcdef",
    });
  });

  it("nama yang sama tanpa membedakan huruf besar-kecil dibalas 409", async () => {
    const manager = await createTestActor({ role: "manager" });
    await insertProduct({ name: "Veeam" });

    const response = await api("POST", "/products", {
      cookie: manager.cookie,
      body: { name: "veeam" },
    });

    expect(response.status).toBe(409);
    const body = await readJson<ErrorBody>(response);
    expect(body.error.code).toBe("conflict");
    expect(body.error.fields).toHaveProperty("name");
  });

  it("indeks unik lower(name) di DB menolak nama yang hanya beda huruf besar-kecil", async () => {
    // Sejak multi-tenant, indeks unik per Tenant (`tenant_id`, lower(name)).
    await env.DB.prepare(
      "INSERT INTO products (id, name, tenant_id) VALUES (?, ?, 'tnt_tps1')",
    )
      .bind("prd_fortinet_a", "Fortinet")
      .run();

    await expect(
      env.DB.prepare(
        "INSERT INTO products (id, name, tenant_id) VALUES (?, ?, 'tnt_tps1')",
      )
        .bind("prd_fortinet_b", "fortinet")
        .run(),
    ).rejects.toThrow(/UNIQUE constraint failed/);
  });

  it("body tidak valid dibalas 400 dengan fields", async () => {
    const manager = await createTestActor({ role: "manager" });

    const response = await api("POST", "/products", {
      cookie: manager.cookie,
      body: { name: "   ", color: "merah" },
    });

    expect(response.status).toBe(400);
    const body = await readJson<ErrorBody>(response);
    expect(body.error.code).toBe("validation");
    expect(body.error.fields).toHaveProperty("name");
    expect(body.error.fields).toHaveProperty("color");
    expect(body.error.requestId.length).toBeGreaterThan(0);
  });

  it("menulis baris audit create dengan source manual", async () => {
    const manager = await createTestActor({ role: "manager" });

    const created = await readJson<ProductView>(
      await api("POST", "/products", {
        cookie: manager.cookie,
        body: { name: "Veeam" },
      }),
    );

    const rows = await auditRowsFor("product", created.id);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      action: "create",
      source: "manual",
      actorPersonnelId: manager.actor.personnelId,
    });
  });
});

describe("PATCH /api/products/:id", () => {
  it("staff non-admin ditolak 403", async () => {
    const staff = await createTestActor({ role: "staff" });
    const product = await insertProduct({ name: "Veeam" });

    const response = await api("PATCH", `/products/${product}`, {
      cookie: staff.cookie,
      body: { name: "Veeam Baru" },
    });

    expect(response.status).toBe(403);
  });

  it("manager mengubah nama dan warna", async () => {
    const manager = await createTestActor({ role: "manager" });
    const product = await insertProduct({ name: "Veeam" });

    const response = await api("PATCH", `/products/${product}`, {
      cookie: manager.cookie,
      body: { name: "Veeam Backup", color: "#112233" },
    });

    expect(response.status).toBe(200);
    expect(await readJson<ProductView>(response)).toMatchObject({
      id: product,
      name: "Veeam Backup",
      color: "#112233",
    });
  });

  it("nama yang bentrok dengan produk lain dibalas 409", async () => {
    const manager = await createTestActor({ role: "manager" });
    await insertProduct({ name: "Trellix" });
    const veeam = await insertProduct({ name: "Veeam" });

    const response = await api("PATCH", `/products/${veeam}`, {
      cookie: manager.cookie,
      body: { name: "TRELLIX" },
    });

    expect(response.status).toBe(409);
  });

  it("mengganti huruf besar-kecil nama sendiri diizinkan", async () => {
    const manager = await createTestActor({ role: "manager" });
    const veeam = await insertProduct({ name: "veeam" });

    const response = await api("PATCH", `/products/${veeam}`, {
      cookie: manager.cookie,
      body: { name: "Veeam" },
    });

    expect(response.status).toBe(200);
  });

  it("menonaktifkan satu-satunya produk aktif staff dibalas 409 dan menyebut namanya", async () => {
    const manager = await createTestActor({ role: "manager" });
    const virgo = await createTestActor({
      role: "staff",
      fullName: "Sandika Virgo",
      shortName: "Virgo",
    });
    const veeam = await insertProduct({ name: "Veeam" });
    await assignProducts(virgo.actor.personnelId, [veeam]);

    const response = await api("PATCH", `/products/${veeam}`, {
      cookie: manager.cookie,
      body: { active: false },
    });

    expect(response.status).toBe(409);
    const body = await readJson<ErrorBody>(response);
    expect(body.error.code).toBe("conflict");
    expect(body.error.message).toBe(
      "Tidak dapat menonaktifkan produk: Sandika Virgo akan tidak memegang produk aktif.",
    );
    const check = await readJson<ProductView[]>(
      await api("GET", "/products?active=1", { cookie: manager.cookie }),
    );
    expect(check.map((p) => p.id)).toContain(veeam);
  });

  it("menonaktifkan produk diizinkan jika staff masih punya produk aktif lain", async () => {
    const manager = await createTestActor({ role: "manager" });
    const staff = await createTestActor({ role: "staff" });
    const veeam = await insertProduct({ name: "Veeam" });
    const trellix = await insertProduct({ name: "Trellix" });
    await assignProducts(staff.actor.personnelId, [veeam, trellix]);

    const response = await api("PATCH", `/products/${veeam}`, {
      cookie: manager.cookie,
      body: { active: false },
    });

    expect(response.status).toBe(200);
    expect((await readJson<ProductView>(response)).active).toBe(false);
  });

  it("produk yang dipegang manager atau staff nonaktif tidak memblokir penonaktifan", async () => {
    const manager = await createTestActor({ role: "manager" });
    const inactiveStaff = await createTestActor({
      role: "staff",
      active: false,
    });
    const veeam = await insertProduct({ name: "Veeam" });
    await assignProducts(manager.actor.personnelId, [veeam]);
    await assignProducts(inactiveStaff.actor.personnelId, [veeam]);

    const response = await api("PATCH", `/products/${veeam}`, {
      cookie: manager.cookie,
      body: { active: false },
    });

    expect(response.status).toBe(200);
  });

  it("beberapa staff yang terdampak disebut namanya dalam pesan", async () => {
    const manager = await createTestActor({ role: "manager" });
    const first = await createTestActor({
      role: "staff",
      fullName: "Adi Satu",
    });
    const second = await createTestActor({
      role: "staff",
      fullName: "Budi Dua",
    });
    const veeam = await insertProduct({ name: "Veeam" });
    await assignProducts(first.actor.personnelId, [veeam]);
    await assignProducts(second.actor.personnelId, [veeam]);

    const response = await api("PATCH", `/products/${veeam}`, {
      cookie: manager.cookie,
      body: { active: false },
    });

    expect(response.status).toBe(409);
    expect((await readJson<ErrorBody>(response)).error.message).toBe(
      "Tidak dapat menonaktifkan produk: Adi Satu dan Budi Dua akan tidak memegang produk aktif.",
    );
  });

  it("mengaktifkan kembali produk tidak diperiksa", async () => {
    const manager = await createTestActor({ role: "manager" });
    const product = await insertProduct({ name: "Veeam", active: false });

    const response = await api("PATCH", `/products/${product}`, {
      cookie: manager.cookie,
      body: { active: true },
    });

    expect(response.status).toBe(200);
    expect((await readJson<ProductView>(response)).active).toBe(true);
  });

  it("mencatat selisih nilai di audit update", async () => {
    const manager = await createTestActor({ role: "manager" });
    const product = await insertProduct({ name: "Veeam" });

    await api("PATCH", `/products/${product}`, {
      cookie: manager.cookie,
      body: { color: "#112233" },
    });

    const rows = await auditRowsFor("product", product);
    const update = rows.find((row) => row.action === "update");
    expect(update?.source).toBe("manual");
    expect(JSON.parse(update?.changesJson ?? "{}")).toEqual({
      before: { color: DEFAULT_COLOR },
      after: { color: "#112233" },
    });
  });

  it("produk tidak ditemukan dibalas 404", async () => {
    const manager = await createTestActor({ role: "manager" });
    const response = await api("PATCH", "/products/prd_tidak_ada", {
      cookie: manager.cookie,
      body: { name: "Baru" },
    });
    expect(response.status).toBe(404);
  });

  it("body kosong dibalas 400", async () => {
    const manager = await createTestActor({ role: "manager" });
    const product = await insertProduct();
    const response = await api("PATCH", `/products/${product}`, {
      cookie: manager.cookie,
      body: {},
    });
    expect(response.status).toBe(400);
    expect((await readJson<ErrorBody>(response)).error.code).toBe("validation");
  });
});

describe("DELETE /api/products/:id", () => {
  it("menghapus produk yang tidak dipakai dan mencatat snapshot di audit", async () => {
    const manager = await createTestActor({ role: "manager" });
    const product = await insertProduct({ name: "Veeam", color: "#112233" });

    const response = await api("DELETE", `/products/${product}`, {
      cookie: manager.cookie,
    });

    expect(response.status).toBe(200);
    expect(await readJson<{ id: string }>(response)).toEqual({ id: product });
    const list = await readJson<ProductView[]>(
      await api("GET", "/products", { cookie: manager.cookie }),
    );
    expect(list.map((p) => p.id)).not.toContain(product);

    const rows = await auditRowsFor("product", product);
    const deleted = rows.find((row) => row.action === "delete");
    expect(deleted).toMatchObject({
      source: "manual",
      actorPersonnelId: manager.actor.personnelId,
    });
    expect(JSON.parse(deleted?.changesJson ?? "{}")).toEqual({
      snapshot: expect.objectContaining({
        id: product,
        name: "Veeam",
        color: "#112233",
        active: true,
      }),
    });
  });

  it("produk yang masih ditugaskan dibalas 409 dan tidak dihapus", async () => {
    const manager = await createTestActor({ role: "manager" });
    const staff = await createTestActor({ role: "staff" });
    const product = await insertProduct({ name: "Veeam" });
    await assignProducts(staff.actor.personnelId, [product]);

    const response = await api("DELETE", `/products/${product}`, {
      cookie: manager.cookie,
    });

    expect(response.status).toBe(409);
    expect((await readJson<ErrorBody>(response)).error.code).toBe("conflict");
    const list = await readJson<ProductView[]>(
      await api("GET", "/products", { cookie: manager.cookie }),
    );
    expect(list.map((p) => p.id)).toContain(product);
  });

  it("produk yang dipakai sertifikasi dibalas 409 dan tidak dihapus (Req 6.7)", async () => {
    const manager = await createTestActor({ role: "manager" });
    const owner = await createTestActor({ role: "staff" });
    const product = await insertProduct({ name: "Veeam" });
    const now = Date.now();
    await getDb(env)
      .insert(schema.certifications)
      .values({
        id: `crt_${crypto.randomUUID()}`,
        personnelId: owner.actor.personnelId,
        issuer: "PearsonVue",
        productId: product,
        name: "VMCE",
        kind: "certification",
        status: "pass",
        date: "2026-04-01",
        expiry: null,
        createdAt: now,
        updatedAt: now,
      });

    const response = await api("DELETE", `/products/${product}`, {
      cookie: manager.cookie,
    });

    expect(response.status).toBe(409);
    expect((await readJson<ErrorBody>(response)).error.code).toBe("conflict");
    const list = await readJson<ProductView[]>(
      await api("GET", "/products", { cookie: manager.cookie }),
    );
    expect(list.map((p) => p.id)).toContain(product);
  });

  it("staff non-admin ditolak 403", async () => {
    const staff = await createTestActor({ role: "staff" });
    const product = await insertProduct();
    const response = await api("DELETE", `/products/${product}`, {
      cookie: staff.cookie,
    });
    expect(response.status).toBe(403);
  });

  it("produk tidak ditemukan dibalas 404", async () => {
    const manager = await createTestActor({ role: "manager" });
    const response = await api("DELETE", "/products/prd_tidak_ada", {
      cookie: manager.cookie,
    });
    expect(response.status).toBe(404);
  });
});

describe("GET /api/products/suggestions", () => {
  it("mengembalikan nama produk aktif lintas tim tanpa duplikat dan tanpa info tim", async () => {
    const otherTenant = await insertTenant();
    const tag = crypto.randomUUID().slice(0, 8);
    await insertProduct({ name: `Saran ${tag}` });
    await insertProduct({ name: `saran ${tag}`, tenantId: otherTenant });
    await insertProduct({ name: `Nonaktif ${tag}`, active: false });
    const staff = await createTestActor({ role: "staff" });

    const response = await api("GET", "/products/suggestions", {
      cookie: staff.cookie,
    });

    expect(response.status).toBe(200);
    const items = await readJson<{ name: string; color: string }[]>(response);
    const ours = items.filter((item) => item.name.toLowerCase().includes(tag));
    expect(ours).toEqual([{ name: `Saran ${tag}`, color: expect.any(String) }]);
    expect(Object.keys(items[0] ?? {}).sort()).toEqual(["color", "name"]);
  });
});
