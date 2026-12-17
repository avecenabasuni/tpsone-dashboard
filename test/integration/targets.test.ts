// Target penjualan per produk: tulis hanya admin, baca semua pengguna login,
// upsert mencocokkan produk + tahun + mata uang, dan audit.
import { env } from "cloudflare:workers";
import { eq } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import type { ProductTargetView } from "../../shared/types";
import { getDb, schema } from "../../worker/db/client";
import { api, type ErrorBody, readJson } from "../helpers/api";
import { createTestActor } from "../helpers/create-test-actor";
import { auditRowsFor } from "../helpers/seed-data";
import { AUTH_WARMUP_TIMEOUT_MS, warmUpAuth } from "../helpers/warm-up-auth";

beforeAll(warmUpAuth, AUTH_WARMUP_TIMEOUT_MS);

let yearCounter = 2200;
/** Tahun unik per test supaya target test lain tidak ikut terbaca. */
function uniqueYear(): number {
  yearCounter -= 1;
  return yearCounter - 100; // 2099 turun, tetap dalam 2020..2100
}

function body(year: number, over: Record<string, unknown> = {}) {
  return {
    product_name: "Fortinet",
    year,
    currency: "IDR",
    q1: 100,
    q2: 200,
    q3: 300,
    q4: 400,
    ...over,
  };
}

async function list(cookie: string, year: number) {
  const response = await api("GET", `/targets?year=${year}`, { cookie });
  expect(response.status).toBe(200);
  return (await readJson<{ items: ProductTargetView[] }>(response)).items;
}

describe("PUT /api/targets", () => {
  it("admin membuat target, total dihitung, dan audit create tercatat", async () => {
    const admin = await createTestActor({ isAdmin: true });
    const year = uniqueYear();
    const response = await api("PUT", "/targets", {
      cookie: admin.cookie,
      body: body(year),
    });
    expect(response.status).toBe(200);
    const view = await readJson<ProductTargetView>(response);
    expect(view).toMatchObject({
      product_name: "Fortinet",
      year,
      currency: "IDR",
      q1: 100,
      q4: 400,
      total: 1000,
    });
    const rows = await auditRowsFor("product_target", view.id);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      action: "create",
      source: "manual",
      actorPersonnelId: admin.actor.personnelId,
    });
  });

  it("produk sama dengan huruf/spasi beda memperbarui baris yang sama", async () => {
    const admin = await createTestActor({ isAdmin: true });
    const year = uniqueYear();
    const first = await readJson<ProductTargetView>(
      await api("PUT", "/targets", { cookie: admin.cookie, body: body(year) }),
    );
    const second = await readJson<ProductTargetView>(
      await api("PUT", "/targets", {
        cookie: admin.cookie,
        body: body(year, {
          product_name: "  FORTINET   ",
          q1: 1,
          q2: 2,
          q3: 3,
          q4: 4,
        }),
      }),
    );
    expect(second.id).toBe(first.id);
    expect(second).toMatchObject({ q1: 1, q4: 4, total: 10 });
    // Nama tampilan mengikuti isian terakhir (spasi dirapikan).
    expect(second.product_name).toBe("FORTINET");

    const items = await list(admin.cookie, year);
    expect(items).toHaveLength(1);
    expect(items[0]?.q2).toBe(2);

    const rows = await auditRowsFor("product_target", first.id);
    expect(rows.map((r) => r.action).sort()).toEqual(["create", "update"]);
  });

  it("produk sama tapi mata uang beda menjadi baris terpisah", async () => {
    const admin = await createTestActor({ isAdmin: true });
    const year = uniqueYear();
    const idr = await readJson<ProductTargetView>(
      await api("PUT", "/targets", { cookie: admin.cookie, body: body(year) }),
    );
    const usd = await readJson<ProductTargetView>(
      await api("PUT", "/targets", {
        cookie: admin.cookie,
        body: body(year, { currency: "USD", q1: 5 }),
      }),
    );
    expect(usd.id).not.toBe(idr.id);
    const items = await list(admin.cookie, year);
    expect(items.map((i) => i.currency).sort()).toEqual(["IDR", "USD"]);
  });

  it("non-admin (staff dan manager) ditolak 403 dan tidak ada baris tersimpan", async () => {
    const year = uniqueYear();
    for (const role of ["staff", "manager"] as const) {
      const actor = await createTestActor({ role });
      const response = await api("PUT", "/targets", {
        cookie: actor.cookie,
        body: body(year),
      });
      expect(response.status).toBe(403);
      expect((await readJson<ErrorBody>(response)).error.code).toBe(
        "forbidden",
      );
    }
    const rows = await getDb(env)
      .select()
      .from(schema.productTargets)
      .where(eq(schema.productTargets.year, year));
    expect(rows).toEqual([]);
  });

  it("tanpa login 401", async () => {
    const response = await api("PUT", "/targets", { body: body(2031) });
    expect(response.status).toBe(401);
  });

  it("validasi: tahun di luar 2020..2100, nominal negatif, mata uang salah -> 400", async () => {
    const admin = await createTestActor({ isAdmin: true });
    for (const bad of [
      body(2019),
      body(2101),
      body(2031, { q1: -1 }),
      body(2031, { currency: "EUR" }),
      body(2031, { product_name: "  " }),
    ]) {
      const response = await api("PUT", "/targets", {
        cookie: admin.cookie,
        body: bad,
      });
      expect(response.status).toBe(400);
      expect((await readJson<ErrorBody>(response)).error.code).toBe(
        "validation",
      );
    }
  });
});

describe("GET /api/targets", () => {
  it("semua pengguna login boleh baca dan hasil difilter per tahun", async () => {
    const admin = await createTestActor({ isAdmin: true });
    const staff = await createTestActor({ role: "staff" });
    const year = uniqueYear();
    const otherYear = uniqueYear();
    for (const [name, y] of [
      ["Veeam", year],
      ["Fortinet", year],
      ["Veeam", otherYear],
    ] as const) {
      const response = await api("PUT", "/targets", {
        cookie: admin.cookie,
        body: body(y, { product_name: name }),
      });
      expect(response.status).toBe(200);
    }
    const items = await list(staff.cookie, year);
    // Urut nama produk.
    expect(items.map((i) => i.product_name)).toEqual(["Fortinet", "Veeam"]);
    expect(items.every((i) => i.year === year)).toBe(true);
    expect(await list(staff.cookie, otherYear)).toHaveLength(1);
  });

  it("tahun wajib dan harus valid -> 400", async () => {
    const staff = await createTestActor({ role: "staff" });
    for (const q of ["", "?year=abc", "?year=1999", "?year=2101"]) {
      const response = await api("GET", `/targets${q}`, {
        cookie: staff.cookie,
      });
      expect(response.status, q).toBe(400);
    }
  });
});

describe("DELETE /api/targets/:id", () => {
  it("admin menghapus dan audit delete menyimpan snapshot", async () => {
    const admin = await createTestActor({ isAdmin: true });
    const year = uniqueYear();
    const created = await readJson<ProductTargetView>(
      await api("PUT", "/targets", { cookie: admin.cookie, body: body(year) }),
    );
    const response = await api("DELETE", `/targets/${created.id}`, {
      cookie: admin.cookie,
    });
    expect(response.status).toBe(200);
    expect(await readJson<{ id: string }>(response)).toEqual({
      id: created.id,
    });
    expect(await list(admin.cookie, year)).toEqual([]);
    const rows = await auditRowsFor("product_target", created.id);
    expect(rows.map((r) => r.action).sort()).toEqual(["create", "delete"]);
    const del = rows.find((r) => r.action === "delete");
    expect(del?.changesJson).toContain("Fortinet");
  });

  it("non-admin 403 dan target tetap ada; id tak dikenal 404", async () => {
    const admin = await createTestActor({ isAdmin: true });
    const staff = await createTestActor({ role: "staff" });
    const year = uniqueYear();
    const created = await readJson<ProductTargetView>(
      await api("PUT", "/targets", { cookie: admin.cookie, body: body(year) }),
    );
    const denied = await api("DELETE", `/targets/${created.id}`, {
      cookie: staff.cookie,
    });
    expect(denied.status).toBe(403);
    expect(await list(admin.cookie, year)).toHaveLength(1);

    const missing = await api("DELETE", `/targets/${crypto.randomUUID()}`, {
      cookie: admin.cookie,
    });
    expect(missing.status).toBe(404);
  });
});
