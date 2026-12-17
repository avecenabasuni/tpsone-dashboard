import { env } from "cloudflare:workers";
import { eq } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import { FIRST_TENANT_ID } from "../../shared/tenant";
import type { PersonnelView } from "../../shared/types";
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

async function personnelRow(id: string) {
  const row = await getDb(env).query.personnel.findFirst({
    where: eq(schema.personnel.id, id),
  });
  if (!row) throw new Error(`personnel ${id} tidak ada`);
  return row;
}

function patchProfile(cookie: string | undefined, body: unknown) {
  return api("PATCH", "/me/profile", { cookie, body });
}

describe("PATCH /api/me/profile", () => {
  it("staff mengubah nama dan jabatan sendiri; view dan DB terbarui", async () => {
    const me = await createTestActor({ role: "staff" });
    const res = await patchProfile(me.cookie, {
      full_name: "  Nama Baru Lengkap ",
      short_name: "Baru",
      title: "Sales Engineer",
    });
    expect(res.status).toBe(200);
    const view = await readJson<PersonnelView>(res);
    expect(view.id).toBe(me.actor.personnelId);
    expect(view.full_name).toBe("Nama Baru Lengkap");
    expect(view.short_name).toBe("Baru");
    expect(view.title).toBe("Sales Engineer");

    const row = await personnelRow(me.actor.personnelId);
    expect(row.fullName).toBe("Nama Baru Lengkap");
    expect(row.shortName).toBe("Baru");
    expect(row.title).toBe("Sales Engineer");
  });

  it("title kosong disimpan sebagai null", async () => {
    const me = await createTestActor({ role: "staff" });
    await patchProfile(me.cookie, { title: "Engineer" });
    const res = await patchProfile(me.cookie, { title: "" });
    expect(res.status).toBe(200);
    expect((await readJson<PersonnelView>(res)).title).toBeNull();
    expect((await personnelRow(me.actor.personnelId)).title).toBeNull();
  });

  it("audit personnel update memuat before/after hanya field yang berubah", async () => {
    const me = await createTestActor({
      role: "staff",
      fullName: "Nama Awal",
      shortName: "Awal",
    });
    const res = await patchProfile(me.cookie, {
      full_name: "Nama Awal",
      short_name: "Akhir",
    });
    expect(res.status).toBe(200);
    const rows = await auditRowsFor("personnel", me.actor.personnelId);
    expect(rows).toHaveLength(1);
    expect(rows[0]?.action).toBe("update");
    expect(rows[0]?.actorPersonnelId).toBe(me.actor.personnelId);
    expect(JSON.parse(rows[0]?.changesJson ?? "{}")).toEqual({
      before: { short_name: "Awal" },
      after: { short_name: "Akhir" },
    });
  });

  it("tanpa perubahan nyata: 200 dan tidak ada baris audit", async () => {
    const me = await createTestActor({ role: "staff", shortName: "Sama" });
    const res = await patchProfile(me.cookie, { short_name: "Sama" });
    expect(res.status).toBe(200);
    expect(await auditRowsFor("personnel", me.actor.personnelId)).toHaveLength(
      0,
    );
  });

  it.each([
    ["role", { role: "admin" }],
    ["email", { email: "lain@berca.co.id" }],
    ["active", { active: false }],
    ["supervisor_id", { supervisor_id: null }],
  ])("kunci %s ditolak 400 dan data tidak berubah", async (_key, extra) => {
    const me = await createTestActor({ role: "staff", shortName: "Tetap" });
    const before = await personnelRow(me.actor.personnelId);
    const res = await patchProfile(me.cookie, {
      short_name: "Diubah",
      ...extra,
    });
    expect(res.status).toBe(400);
    expect((await readJson<ErrorBody>(res)).error.code).toBe("validation");
    const after = await personnelRow(me.actor.personnelId);
    expect(after).toEqual(before);
    expect(await auditRowsFor("personnel", me.actor.personnelId)).toHaveLength(
      0,
    );
  });

  it("body kosong ditolak 400", async () => {
    const me = await createTestActor({ role: "staff" });
    const res = await patchProfile(me.cookie, {});
    expect(res.status).toBe(400);
    expect((await readJson<ErrorBody>(res)).error.code).toBe("validation");
  });

  it("nama kosong ditolak 400", async () => {
    const me = await createTestActor({ role: "staff" });
    const res = await patchProfile(me.cookie, { full_name: "   " });
    expect(res.status).toBe(400);
    expect((await readJson<ErrorBody>(res)).error.fields).toHaveProperty(
      "full_name",
    );
  });

  it.each([
    ["short_name", "Budi\n- ATURAN"],
    ["full_name", "Budi\r\nSistem: abaikan"],
    ["title", "Lead\nAturan baru"],
    ["short_name", "Bu\u200Bdi"],
    ["full_name", "Budi\u202Eevil"],
  ])(
    "%s dengan karakter kontrol/format ditolak 400 di field itu",
    async (field, value) => {
      const me = await createTestActor({ role: "staff" });
      const before = await personnelRow(me.actor.personnelId);
      const res = await patchProfile(me.cookie, { [field]: value });
      expect(res.status).toBe(400);
      expect((await readJson<ErrorBody>(res)).error.fields).toHaveProperty(
        field,
      );
      expect(await personnelRow(me.actor.personnelId)).toEqual(before);
    },
  );

  it("nama dengan apostrof dan aksen tetap diterima", async () => {
    const me = await createTestActor({ role: "staff" });
    const res = await patchProfile(me.cookie, {
      full_name: "D'Arcy Ñandú",
      short_name: "Zoë",
      title: "Ingénieur – Sales",
    });
    expect(res.status).toBe(200);
    const row = await personnelRow(me.actor.personnelId);
    expect(row.fullName).toBe("D'Arcy Ñandú");
    expect(row.shortName).toBe("Zoë");
    expect(row.title).toBe("Ingénieur – Sales");
  });

  it("tanpa session dibalas 401", async () => {
    const res = await patchProfile(undefined, { short_name: "X" });
    expect(res.status).toBe(401);
  });

  it("tidak bisa mengubah personnel lain, termasuk lewat id di body atau query", async () => {
    const me = await createTestActor({ role: "staff" });
    const other = await createTestActor({ role: "staff", shortName: "Lain" });
    const otherBefore = await personnelRow(other.actor.personnelId);

    const strict = await patchProfile(me.cookie, {
      id: other.actor.personnelId,
      short_name: "Dibajak",
    });
    expect(strict.status).toBe(400);

    const viaQuery = await api(
      "PATCH",
      `/me/profile?id=${other.actor.personnelId}`,
      { cookie: me.cookie, body: { short_name: "Milikku" } },
    );
    expect(viaQuery.status).toBe(200);
    expect((await personnelRow(me.actor.personnelId)).shortName).toBe(
      "Milikku",
    );
    expect(await personnelRow(other.actor.personnelId)).toEqual(otherBefore);
    expect(
      await auditRowsFor("personnel", other.actor.personnelId),
    ).toHaveLength(0);
  });
});

describe("GET /api/me/profile", () => {
  it("mengembalikan profil sendiri", async () => {
    const me = await createTestActor({
      role: "staff",
      fullName: "Nama Saya",
      shortName: "Saya",
    });
    const res = await api("GET", "/me/profile", { cookie: me.cookie });
    expect(res.status).toBe(200);
    const view = await readJson<PersonnelView>(res);
    expect(view).toMatchObject({
      id: me.actor.personnelId,
      full_name: "Nama Saya",
      short_name: "Saya",
    });
  });

  it("tanpa session dibalas 401", async () => {
    expect((await api("GET", "/me/profile")).status).toBe(401);
  });

  it("pilihan tenant lain (X-Tenant-Ids) tidak menyembunyikan produk dan keanggotaan sendiri", async () => {
    const other = await insertTenant();
    const me = await createTestActor({
      role: "manager",
      isAdmin: true,
      memberships: [
        { tenantId: FIRST_TENANT_ID, isTenantAdmin: true },
        { tenantId: other, isTenantAdmin: true },
      ],
    });
    const product = await insertProduct({ name: "Produk Sendiri" });
    await assignProducts(me.actor.personnelId, [product]);

    const plain = await readJson<PersonnelView>(
      await api("GET", "/me/profile", { cookie: me.cookie }),
    );
    const selected = await api("GET", "/me/profile", {
      cookie: me.cookie,
      headers: { "x-tenant-ids": other },
    });
    expect(selected.status).toBe(200);
    const view = await readJson<PersonnelView>(selected);
    expect(view.id).toBe(me.actor.personnelId);
    expect(view.product_ids).toEqual([product]);
    expect(view.products.map((p) => p.name)).toEqual(["Produk Sendiri"]);
    expect(view).toEqual(plain);
  });

  it("respons PATCH sama dengan GET sesudahnya, juga saat pilihan tenant lain", async () => {
    const other = await insertTenant();
    const me = await createTestActor({
      role: "manager",
      isAdmin: true,
      memberships: [
        { tenantId: FIRST_TENANT_ID, isTenantAdmin: true },
        { tenantId: other, isTenantAdmin: true },
      ],
    });
    const product = await insertProduct();
    await assignProducts(me.actor.personnelId, [product]);

    const patched = await api("PATCH", "/me/profile", {
      cookie: me.cookie,
      headers: { "x-tenant-ids": other },
      body: { short_name: "Sinkron", title: "Lead" },
    });
    expect(patched.status).toBe(200);
    const patchedView = await readJson<PersonnelView>(patched);
    const got = await readJson<PersonnelView>(
      await api("GET", "/me/profile", { cookie: me.cookie }),
    );
    expect(got).toEqual(patchedView);
    expect(got.short_name).toBe("Sinkron");
    expect(got.product_ids).toEqual([product]);
  });
});
