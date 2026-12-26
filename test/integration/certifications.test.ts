import { env } from "cloudflare:workers";
import { beforeAll, describe, expect, it } from "vitest";
import type {
  CertificationListResponse,
  CertificationView,
} from "../../shared/types";
import { api, type ErrorBody, readJson } from "../helpers/api";
import { createTestActor, type TestActor } from "../helpers/create-test-actor";
import { jakartaOffset, jakartaToday } from "../helpers/project-fixtures";
import { insertProduct } from "../helpers/seed-data";
import { AUTH_WARMUP_TIMEOUT_MS, warmUpAuth } from "../helpers/warm-up-auth";

beforeAll(warmUpAuth, AUTH_WARMUP_TIMEOUT_MS);

function createCert(actor: TestActor, body: Record<string, unknown>) {
  return api("POST", "/certifications", { cookie: actor.cookie, body });
}

/** Body sertifikasi yang valid. `overrides` menimpa field tertentu. */
function validBody(overrides: Record<string, unknown> = {}) {
  return {
    issuer: "PearsonVue",
    name: "Veeam Technical Sales Professional",
    kind: "certification",
    status: "planned",
    date: jakartaToday(),
    ...overrides,
  };
}

async function createOk(
  actor: TestActor,
  overrides: Record<string, unknown>,
): Promise<CertificationView> {
  const response = await createCert(actor, validBody(overrides));
  expect(response.status).toBe(201);
  return readJson<CertificationView>(response);
}

describe("pencarian sertifikasi", () => {
  it("mencari penerbit sebelum paginasi dan tidak menyertakan catatan staf lain", async () => {
    const staff = await createTestActor({ role: "staff" });
    const other = await createTestActor({ role: "staff" });
    await createOk(other, { issuer: "North Academy" });
    await createOk(staff, { issuer: "North Academy", date: jakartaOffset(-3) });
    const match = await createOk(staff, {
      issuer: "North Academy",
      date: jakartaOffset(-1),
    });
    await createOk(staff, { issuer: "South Academy" });
    const response = await api("GET", "/certifications?q=nOrTh&limit=1", {
      cookie: staff.cookie,
    });
    const body = await readJson<CertificationListResponse>(response);
    expect(body.items.map((item) => item.id)).toEqual([match.id]);
    expect(body.has_more).toBe(true);
  });
});

describe("POST /api/certifications", () => {
  it("staff mencatat untuk dirinya sendiri dan expiry_status dihitung", async () => {
    const staff = await createTestActor({ role: "staff" });

    const created = await createOk(staff, {
      kind: "training",
      status: "done",
      date: jakartaOffset(-3),
      expiry: jakartaOffset(120),
    });

    expect(created.personnel.id).toBe(staff.actor.personnelId);
    expect(created.expiry_status).toBe("valid");
    expect(created.can_edit).toBe(true);
  });

  it("status yang tidak sesuai tipe training dibalas 400 dengan field status", async () => {
    const staff = await createTestActor({ role: "staff" });

    const response = await createCert(
      staff,
      validBody({ kind: "training", status: "pass" }),
    );

    expect(response.status).toBe(400);
    const body = await readJson<ErrorBody>(response);
    expect(body.error.fields).toHaveProperty("status");
  });

  it("status yang tidak sesuai tipe sertifikasi dibalas 400 dengan field status", async () => {
    const staff = await createTestActor({ role: "staff" });

    const response = await createCert(
      staff,
      validBody({ kind: "certification", status: "done" }),
    );

    expect(response.status).toBe(400);
    const body = await readJson<ErrorBody>(response);
    expect(body.error.fields).toHaveProperty("status");
  });

  it("expiry yang tidak lebih besar dari tanggal dibalas 400 dengan field expiry", async () => {
    const staff = await createTestActor({ role: "staff" });

    const response = await createCert(
      staff,
      validBody({ date: jakartaOffset(-10), expiry: jakartaOffset(-10) }),
    );

    expect(response.status).toBe(400);
    const body = await readJson<ErrorBody>(response);
    expect(body.error.fields).toHaveProperty("expiry");
  });

  it("status selesai dengan tanggal di masa depan dibalas 400 dengan field date", async () => {
    const staff = await createTestActor({ role: "staff" });

    const response = await createCert(
      staff,
      validBody({ status: "pass", date: jakartaOffset(1) }),
    );

    expect(response.status).toBe(400);
    const body = await readJson<ErrorBody>(response);
    expect(body.error.fields).toHaveProperty("date");
  });

  it("status planned boleh bertanggal di masa depan", async () => {
    const staff = await createTestActor({ role: "staff" });

    const response = await createCert(
      staff,
      validBody({ status: "planned", date: jakartaOffset(10) }),
    );

    expect(response.status).toBe(201);
  });

  it("atasan tanpa personnel_id dibalas 400, dan dengan personnel_id bawahan dicatat untuk bawahan itu", async () => {
    const manager = await createTestActor({ role: "manager" });
    const staff = await createTestActor({
      role: "staff",
      supervisorId: manager.actor.personnelId,
    });

    const missing = await createCert(manager, validBody());
    expect(missing.status).toBe(400);
    expect((await readJson<ErrorBody>(missing)).error.fields).toHaveProperty(
      "personnel_id",
    );

    const ok = await createCert(
      manager,
      validBody({ personnel_id: staff.actor.personnelId }),
    );
    expect(ok.status).toBe(201);
    const created = await readJson<CertificationView>(ok);
    expect(created.personnel.id).toBe(staff.actor.personnelId);
  });

  it("produk yang tidak ada dibalas 400 dengan field product_id", async () => {
    const staff = await createTestActor({ role: "staff" });

    const response = await createCert(
      staff,
      validBody({ product_id: "produk-tidak-ada" }),
    );

    expect(response.status).toBe(400);
    const body = await readJson<ErrorBody>(response);
    expect(body.error.fields).toHaveProperty("product_id");
  });

  it("tanpa session dibalas 401", async () => {
    const response = await api("POST", "/certifications", {
      body: validBody(),
    });

    expect(response.status).toBe(401);
  });
});

describe("PATCH dan DELETE /api/certifications/:id", () => {
  it("staff lain tidak bisa mengubah atau menghapus sertifikasi orang", async () => {
    const owner = await createTestActor({ role: "staff" });
    const other = await createTestActor({ role: "staff" });
    const cert = await createOk(owner, {});

    const patched = await api("PATCH", `/certifications/${cert.id}`, {
      cookie: other.cookie,
      body: { name: "Diubah orang lain" },
    });
    // Sertifikasi orang lain di luar jangkauan staff: tidak terlihat (404).
    expect(patched.status).toBe(404);

    const deleted = await api("DELETE", `/certifications/${cert.id}`, {
      cookie: other.cookie,
    });
    expect(deleted.status).toBe(404);
  });

  it("manager tanpa bawahan selalu mencatat untuk dirinya sendiri", async () => {
    const manager = await createTestActor({ role: "manager" });
    const other = await createTestActor({ role: "staff" });

    const response = await createCert(
      manager,
      validBody({ personnel_id: other.actor.personnelId }),
    );

    expect(response.status).toBe(201);
    const created = await readJson<CertificationView>(response);
    expect(created.personnel.id).toBe(manager.actor.personnelId);
  });

  it("atasan memilih personnel di luar bawahannya dibalas 403", async () => {
    const manager = await createTestActor({ role: "manager" });
    await createTestActor({
      role: "staff",
      supervisorId: manager.actor.personnelId,
    });
    const outsider = await createTestActor({ role: "staff" });

    const response = await createCert(
      manager,
      validBody({ personnel_id: outsider.actor.personnelId }),
    );

    expect(response.status).toBe(403);
  });

  it("pemilik yang mengubah status ke nilai yang tidak sesuai tipe dibalas 400", async () => {
    const staff = await createTestActor({ role: "staff" });
    const cert = await createOk(staff, { kind: "training", status: "planned" });

    const response = await api("PATCH", `/certifications/${cert.id}`, {
      cookie: staff.cookie,
      body: { status: "pass" },
    });

    expect(response.status).toBe(400);
    const body = await readJson<ErrorBody>(response);
    expect(body.error.fields).toHaveProperty("status");
  });

  it("mengubah ke status selesai dengan tanggal masa depan dibalas 400", async () => {
    const staff = await createTestActor({ role: "staff" });
    const cert = await createOk(staff, {});

    const response = await api("PATCH", `/certifications/${cert.id}`, {
      cookie: staff.cookie,
      body: { status: "pass", date: jakartaOffset(2) },
    });

    expect(response.status).toBe(400);
  });

  it("atasan boleh mengubah lalu menghapus sertifikasi bawahan", async () => {
    const manager = await createTestActor({ role: "manager" });
    const staff = await createTestActor({
      role: "staff",
      supervisorId: manager.actor.personnelId,
    });
    const cert = await createOk(staff, {});

    const patched = await api("PATCH", `/certifications/${cert.id}`, {
      cookie: manager.cookie,
      body: { status: "pass", date: jakartaOffset(-1) },
    });
    expect(patched.status).toBe(200);
    expect((await readJson<CertificationView>(patched)).status).toBe("pass");

    const deleted = await api("DELETE", `/certifications/${cert.id}`, {
      cookie: manager.cookie,
    });
    expect(deleted.status).toBe(200);
  });

  it("manager yang bukan atasan pemilik tidak bisa mengubah sertifikasi", async () => {
    const staff = await createTestActor({ role: "staff" });
    const manager = await createTestActor({ role: "manager" });
    const cert = await createOk(staff, {});

    const patched = await api("PATCH", `/certifications/${cert.id}`, {
      cookie: manager.cookie,
      body: { name: "Bukan atasan" },
    });

    expect(patched.status).toBe(404);
    const deleted = await api("DELETE", `/certifications/${cert.id}`, {
      cookie: manager.cookie,
    });
    expect(deleted.status).toBe(404);
  });

  it("sertifikasi yang tidak ada dibalas 404", async () => {
    const staff = await createTestActor({ role: "staff" });

    const response = await api("PATCH", "/certifications/tidak-ada", {
      cookie: staff.cookie,
      body: { name: "Tidak ada" },
    });

    expect(response.status).toBe(404);
  });

  it("produk yang dipakai sertifikasi tidak bisa dihapus (409)", async () => {
    const manager = await createTestActor({ role: "manager" });
    const staff = await createTestActor({ role: "staff" });
    const productId = await insertProduct();
    await createOk(staff, { product_id: productId });

    const response = await api("DELETE", `/products/${productId}`, {
      cookie: manager.cookie,
    });

    expect(response.status).toBe(409);
  });
});

describe("GET /api/certifications", () => {
  it("memuat sisa sertifikasi tanpa duplikat saat tanggal dan nama sama", async () => {
    const staff = await createTestActor({ role: "staff" });
    const owner = staff.actor.personnelId;
    await env.DB.prepare(`
      WITH RECURSIVE seq(n) AS (SELECT 1 UNION ALL SELECT n+1 FROM seq WHERE n < 201)
      INSERT INTO certifications(id, personnel_id, issuer, name, kind, status, date, created_at, updated_at)
      SELECT ?1 || '-' || n, ?1, 'Demo', 'Cloud', 'certification', 'planned', ?2, 1, 1 FROM seq
    `)
      .bind(owner, jakartaToday())
      .run();
    const page = (offset: number) =>
      api("GET", `/certifications?tps=${owner}&offset=${offset}`, {
        cookie: staff.cookie,
      });
    const first = await readJson<CertificationListResponse>(await page(0));
    const last = await readJson<CertificationListResponse>(await page(200));
    expect(first.has_more).toBe(true);
    expect(first.items).toHaveLength(200);
    expect(last.has_more).toBe(false);
    expect(last.items).toHaveLength(1);
    expect(
      new Set([...first.items, ...last.items].map((item) => item.id)).size,
    ).toBe(201);
    expect((await page(-1)).status).toBe(400);
  });

  it("memfilter berdasarkan status expiry", async () => {
    const staff = await createTestActor({ role: "staff" });
    await createOk(staff, {
      kind: "training",
      name: "Sudah lewat",
      status: "done",
      date: jakartaOffset(-30),
      expiry: jakartaOffset(-1),
    });
    await createOk(staff, {
      kind: "training",
      name: "Segera habis",
      status: "done",
      date: jakartaOffset(-30),
      expiry: jakartaOffset(30),
    });
    await createOk(staff, {
      kind: "training",
      name: "Masih lama",
      status: "done",
      date: jakartaOffset(-30),
      expiry: jakartaOffset(200),
    });

    const names = async (query: string) =>
      (
        await readJson<CertificationListResponse>(
          await api(
            "GET",
            `/certifications${query}&tps=${staff.actor.personnelId}`,
            { cookie: staff.cookie },
          ),
        )
      ).items.map((item) => item.name);

    expect(await names("?expiry=expired")).toEqual(["Sudah lewat"]);
    expect(await names("?expiry=expiring")).toEqual(["Segera habis"]);
    expect(await names("?expiry=valid")).toEqual(["Masih lama"]);
  });

  it("daftar penerbit berisi penerbit yang pernah dipakai", async () => {
    const staff = await createTestActor({ role: "staff" });
    await createOk(staff, { issuer: "Penerbit Uji Sertifikat" });

    const response = await api("GET", "/certifications/issuers", {
      cookie: staff.cookie,
    });

    expect(response.status).toBe(200);
    const issuers = await readJson<string[]>(response);
    expect(issuers).toContain("Penerbit Uji Sertifikat");
  });
});
