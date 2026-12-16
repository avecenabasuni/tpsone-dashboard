import { env } from "cloudflare:workers";
import { eq } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import { FIRST_TENANT_ID } from "../../shared/tenant";
import type { PersonnelView } from "../../shared/types";
import { getDb, schema } from "../../worker/db/client";
import { api, type ErrorBody, readJson } from "../helpers/api";
import { createTestActor } from "../helpers/create-test-actor";
import {
  allAuditRows,
  allPersonnelProductRows,
  assignProducts,
  auditRowsFor,
  insertProduct,
} from "../helpers/seed-data";
import { AUTH_WARMUP_TIMEOUT_MS, warmUpAuth } from "../helpers/warm-up-auth";

beforeAll(warmUpAuth, AUTH_WARMUP_TIMEOUT_MS);

// Seed dari migrasi 0001. Admin ber-role staff tanpa produk, dan manager.
const SEED_ADMIN_ID = "psn_rizki_soeharto";
const SEED_MANAGER_ID = "psn_rizki_ardiansyah";
const STAFF_MESSAGE = "Staff wajib memegang minimal 1 produk.";

/** Semua baris `tenant_members` milik satu personnel. */
async function membershipRows(personnelId: string) {
  return getDb(env)
    .select()
    .from(schema.tenantMembers)
    .where(eq(schema.tenantMembers.personnelId, personnelId));
}

async function listTeam(
  cookie: string,
  includeInactive = false,
): Promise<PersonnelView[]> {
  const path = includeInactive ? "/personnel?include_inactive=1" : "/personnel";
  return readJson<PersonnelView[]>(await api("GET", path, { cookie }));
}

describe("GET /api/personnel (Requirement 3.8)", () => {
  it("staff melihat personnel aktif beserta produk yang dipegang", async () => {
    const staff = await createTestActor({ role: "staff" });
    const product = await insertProduct({ name: "Veeam" });
    await assignProducts(SEED_MANAGER_ID, [product]);

    const team = await listTeam(staff.cookie);

    const ids = team.map((person) => person.id);
    expect(ids).toContain(SEED_MANAGER_ID);
    // Personnel ber-role admin disembunyikan dari non-admin.
    expect(ids).not.toContain(SEED_ADMIN_ID);
    const manager = team.find((person) => person.id === SEED_MANAGER_ID);
    expect(manager?.product_ids).toEqual([product]);
    expect(manager?.products[0]).toMatchObject({ name: "Veeam", active: true });
  });

  it("personnel nonaktif disembunyikan, kecuali admin meminta include_inactive", async () => {
    const staff = await createTestActor({ role: "staff" });
    const admin = await createTestActor({ role: "staff", isAdmin: true });
    const gone = await createTestActor({
      role: "staff",
      active: false,
      fullName: "Sudah Keluar",
    });

    const defaultList = await listTeam(staff.cookie);
    const adminList = await listTeam(admin.cookie, true);

    expect(defaultList.map((person) => person.id)).not.toContain(
      gone.actor.personnelId,
    );
    expect(adminList.map((person) => person.id)).toContain(
      gone.actor.personnelId,
    );
  });

  it("non-admin yang meminta include_inactive ditolak 403", async () => {
    const staff = await createTestActor({ role: "staff" });
    const manager = await createTestActor({ role: "manager" });

    for (const person of [staff, manager]) {
      const response = await api("GET", "/personnel?include_inactive=1", {
        cookie: person.cookie,
      });
      expect(response.status).toBe(403);
      expect((await readJson<ErrorBody>(response)).error.code).toBe(
        "forbidden",
      );
    }
  });
});

describe("POST /api/personnel (Requirement 2.2, 3.1, 3.2, 3.6)", () => {
  const newStaff = {
    full_name: "Sandika Virgo",
    short_name: "Virgo",
    email: "virgo@berca.co.id",
    role: "staff",
    title: "TPS",
  };

  it("staff dan manager non-admin ditolak 403 tanpa menambah personnel", async () => {
    const staff = await createTestActor({ role: "staff" });
    const manager = await createTestActor({ role: "manager" });
    const product = await insertProduct();
    const before = (await listTeam(staff.cookie, true)).length;

    for (const person of [staff, manager]) {
      const response = await api("POST", "/personnel", {
        cookie: person.cookie,
        body: { ...newStaff, product_ids: [product] },
      });
      expect(response.status).toBe(403);
    }

    expect((await listTeam(staff.cookie, true)).length).toBe(before);
  });

  it("admin menambah staff dengan produk aktif, belum tertaut login", async () => {
    const admin = await createTestActor({ role: "staff", isAdmin: true });
    const product = await insertProduct({ name: "Veeam" });

    const response = await api("POST", "/personnel", {
      cookie: admin.cookie,
      body: { ...newStaff, tenant_id: FIRST_TENANT_ID, product_ids: [product] },
    });

    expect(response.status).toBe(201);
    const created = await readJson<PersonnelView>(response);
    expect(created).toMatchObject({
      email: "virgo@berca.co.id",
      full_name: "Sandika Virgo",
      short_name: "Virgo",
      title: "TPS",
      role: "staff",
      is_admin: false,
      active: true,
      linked: false,
      product_ids: [product],
    });
  });

  it("email dengan spasi dan huruf besar disimpan dalam huruf kecil", async () => {
    const admin = await createTestActor({ role: "staff", isAdmin: true });

    const response = await api("POST", "/personnel", {
      cookie: admin.cookie,
      body: {
        full_name: "Foo Bar",
        short_name: "Foo",
        email: " Foo@Berca.co.id ",
        role: "manager",
      },
    });

    expect(response.status).toBe(201);
    expect((await readJson<PersonnelView>(response)).email).toBe(
      "foo@berca.co.id",
    );
  });

  it("staff tanpa produk ditolak 400 dengan pesan baku", async () => {
    const admin = await createTestActor({ role: "staff", isAdmin: true });

    const response = await api("POST", "/personnel", {
      cookie: admin.cookie,
      body: { ...newStaff, tenant_id: FIRST_TENANT_ID, product_ids: [] },
    });

    expect(response.status).toBe(400);
    const body = await readJson<ErrorBody>(response);
    expect(body.error.code).toBe("validation");
    expect(body.error.fields?.product_ids).toBe(STAFF_MESSAGE);
  });

  it("staff tanpa tenant_id dan tanpa produk diterima 201 tanpa keanggotaan (MT-10)", async () => {
    const admin = await createTestActor({ role: "staff", isAdmin: true });

    const response = await api("POST", "/personnel", {
      cookie: admin.cookie,
      body: {
        ...newStaff,
        email: `tanpa.tim.${crypto.randomUUID().slice(0, 8)}@berca.co.id`,
      },
    });

    expect(response.status).toBe(201);
    const created = await readJson<PersonnelView>(response);
    expect(created).toMatchObject({ role: "staff", product_ids: [] });
    expect(await membershipRows(created.id)).toEqual([]);
  });

  it("product_ids tanpa tenant_id ditolak 400 tanpa membuat personnel", async () => {
    const admin = await createTestActor({ role: "staff", isAdmin: true });
    const product = await insertProduct();
    const email = `produk.tanpa.tim.${crypto.randomUUID().slice(0, 8)}@berca.co.id`;

    for (const role of ["staff", "manager"]) {
      const response = await api("POST", "/personnel", {
        cookie: admin.cookie,
        body: { ...newStaff, email, role, product_ids: [product] },
      });
      expect(response.status).toBe(400);
      const body = await readJson<ErrorBody>(response);
      expect(body.error.code).toBe("validation");
      expect(body.error.fields?.product_ids).toBe(
        "Pilih tim dulu sebelum memilih produk.",
      );
    }
    const team = await listTeam(admin.cookie, true);
    expect(team.map((person) => person.email)).not.toContain(email);
  });

  it("manager tanpa produk diterima", async () => {
    const admin = await createTestActor({ role: "staff", isAdmin: true });

    const response = await api("POST", "/personnel", {
      cookie: admin.cookie,
      body: {
        full_name: "Manager Baru",
        short_name: "Manager",
        email: "manager.baru@berca.co.id",
        role: "manager",
      },
    });

    expect(response.status).toBe(201);
    expect((await readJson<PersonnelView>(response)).product_ids).toEqual([]);
  });

  it("email di luar @berca.co.id ditolak 400", async () => {
    const admin = await createTestActor({ role: "staff", isAdmin: true });

    const response = await api("POST", "/personnel", {
      cookie: admin.cookie,
      body: {
        ...newStaff,
        email: "virgo@gmail.com",
        product_ids: [await insertProduct()],
      },
    });

    expect(response.status).toBe(400);
    expect((await readJson<ErrorBody>(response)).error.fields).toHaveProperty(
      "email",
    );
  });

  it("produk nonaktif ditolak 400", async () => {
    const admin = await createTestActor({ role: "staff", isAdmin: true });
    const inactive = await insertProduct({ active: false });

    const response = await api("POST", "/personnel", {
      cookie: admin.cookie,
      body: { ...newStaff, product_ids: [inactive] },
    });

    expect(response.status).toBe(400);
    expect((await readJson<ErrorBody>(response)).error.fields).toHaveProperty(
      "product_ids",
    );
  });

  it("email ganda (tanpa membedakan huruf besar) dibalas 409 tanpa meninggalkan baris parsial", async () => {
    const admin = await createTestActor({ role: "staff", isAdmin: true });
    const product = await insertProduct();
    const teamBefore = (await listTeam(admin.cookie, true)).length;
    const linksBefore = (await allPersonnelProductRows()).length;
    const auditBefore = (await allAuditRows()).length;

    const response = await api("POST", "/personnel", {
      cookie: admin.cookie,
      body: {
        ...newStaff,
        email: "Rizki.Soeharto@berca.co.id",
        product_ids: [product],
      },
    });

    expect(response.status).toBe(409);
    expect((await readJson<ErrorBody>(response)).error.fields).toHaveProperty(
      "email",
    );
    expect((await listTeam(admin.cookie, true)).length).toBe(teamBefore);
    expect((await allPersonnelProductRows()).length).toBe(linksBefore);
    expect((await allAuditRows()).length).toBe(auditBefore);
  });
});

describe("PATCH /api/personnel/:id (Requirement 2.2, 3.2, 3.7, 3.10)", () => {
  it("non-admin ditolak 403", async () => {
    const staff = await createTestActor({ role: "staff" });
    const manager = await createTestActor({ role: "manager" });

    for (const person of [staff, manager]) {
      const response = await api("PATCH", `/personnel/${SEED_MANAGER_ID}`, {
        cookie: person.cookie,
        body: { full_name: "Diubah" },
      });
      expect(response.status).toBe(403);
    }
  });

  it("admin mengubah nama staff yang belum punya produk", async () => {
    const admin = await createTestActor({ role: "staff", isAdmin: true });

    const response = await api("PATCH", `/personnel/${SEED_ADMIN_ID}`, {
      cookie: admin.cookie,
      body: { full_name: "Rizki Roihan S." },
    });

    expect(response.status).toBe(200);
    expect((await readJson<PersonnelView>(response)).full_name).toBe(
      "Rizki Roihan S.",
    );
  });

  it("email personnel yang sudah tertaut ke login dibalas 409", async () => {
    const admin = await createTestActor({ role: "staff", isAdmin: true });
    const linked = await createTestActor({ role: "manager" });

    const response = await api(
      "PATCH",
      `/personnel/${linked.actor.personnelId}`,
      {
        cookie: admin.cookie,
        body: { email: "baru.saja@berca.co.id" },
      },
    );

    expect(response.status).toBe(409);
    expect((await readJson<ErrorBody>(response)).error.fields).toHaveProperty(
      "email",
    );
  });

  it("email personnel yang belum tertaut boleh diubah", async () => {
    const admin = await createTestActor({ role: "staff", isAdmin: true });

    const response = await api("PATCH", `/personnel/${SEED_MANAGER_ID}`, {
      cookie: admin.cookie,
      body: { email: "ardi.baru@berca.co.id" },
    });

    expect(response.status).toBe(200);
    expect((await readJson<PersonnelView>(response)).email).toBe(
      "ardi.baru@berca.co.id",
    );
  });

  it("email yang sudah dipakai personnel lain dibalas 409", async () => {
    const admin = await createTestActor({ role: "staff", isAdmin: true });

    const response = await api("PATCH", `/personnel/${SEED_MANAGER_ID}`, {
      cookie: admin.cookie,
      body: { email: "rizki.soeharto@berca.co.id" },
    });

    expect(response.status).toBe(409);
  });

  it("menurunkan atau menonaktifkan admin aktif terakhir, termasuk diri sendiri, dibalas 409 tanpa audit baru", async () => {
    const admin = await createTestActor({ role: "staff", isAdmin: true });
    // Akun admin seed dinonaktifkan dulu supaya `admin` menjadi satu-satunya.
    const deactivateSeed = await api("PATCH", `/personnel/${SEED_ADMIN_ID}`, {
      cookie: admin.cookie,
      body: { active: false },
    });
    expect(deactivateSeed.status).toBe(200);
    const selfId = admin.actor.personnelId;
    const auditBefore = (await auditRowsFor("personnel", selfId)).length;

    for (const body of [{ active: false }, { role: "manager" }]) {
      const response = await api("PATCH", `/personnel/${selfId}`, {
        cookie: admin.cookie,
        body,
      });
      expect(response.status).toBe(409);
      expect((await readJson<ErrorBody>(response)).error.message).toBe(
        "Harus tersisa minimal satu admin aktif.",
      );
    }

    expect((await auditRowsFor("personnel", selfId)).length).toBe(auditBefore);
    const self = (await listTeam(admin.cookie, true)).find(
      (person) => person.id === selfId,
    );
    expect(self).toMatchObject({ is_admin: true, active: true });
  });

  it("dengan dua admin, menurunkan salah satu dicatat tepat satu audit update", async () => {
    const actingAdmin = await createTestActor({ role: "staff", isAdmin: true });
    const otherAdmin = await createTestActor({ role: "staff", isAdmin: true });
    const targetId = otherAdmin.actor.personnelId;

    const response = await api("PATCH", `/personnel/${targetId}`, {
      cookie: actingAdmin.cookie,
      body: { role: "manager" },
    });

    expect(response.status).toBe(200);
    expect((await readJson<PersonnelView>(response)).is_admin).toBe(false);
    const updates = (await auditRowsFor("personnel", targetId)).filter(
      (row) => row.action === "update",
    );
    expect(updates).toHaveLength(1);
    expect(updates[0]?.source).toBe("manual");
    expect(JSON.parse(updates[0]?.changesJson ?? "{}")).toEqual({
      before: { role: "admin" },
      after: { role: "manager" },
    });
  });

  it("menonaktifkan personnel non-admin lewat jalur guard dicatat tepat satu audit update", async () => {
    const admin = await createTestActor({ role: "staff", isAdmin: true });

    const response = await api("PATCH", `/personnel/${SEED_MANAGER_ID}`, {
      cookie: admin.cookie,
      body: { active: false, short_name: "Ardi Nonaktif" },
    });

    expect(response.status).toBe(200);
    expect(await readJson<PersonnelView>(response)).toMatchObject({
      active: false,
      short_name: "Ardi Nonaktif",
    });
    const updates = (await auditRowsFor("personnel", SEED_MANAGER_ID)).filter(
      (row) => row.action === "update",
    );
    expect(updates).toHaveLength(1);
    expect(updates[0]?.actorPersonnelId).toBe(admin.actor.personnelId);
    expect(JSON.parse(updates[0]?.changesJson ?? "{}")).toEqual({
      before: { short_name: "Ardi", active: true },
      after: { short_name: "Ardi Nonaktif", active: false },
    });
  });

  it("manager tanpa produk tidak bisa diubah menjadi staff sebelum punya produk", async () => {
    const admin = await createTestActor({ role: "staff", isAdmin: true });

    const rejected = await api("PATCH", `/personnel/${SEED_MANAGER_ID}`, {
      cookie: admin.cookie,
      body: { role: "staff" },
    });
    expect(rejected.status).toBe(400);
    expect((await readJson<ErrorBody>(rejected)).error.fields?.role).toBe(
      STAFF_MESSAGE,
    );

    const product = await insertProduct({ name: "Trellix" });
    const assigned = await api(
      "PUT",
      `/personnel/${SEED_MANAGER_ID}/products`,
      {
        cookie: admin.cookie,
        body: { product_ids: [product] },
      },
    );
    expect(assigned.status).toBe(200);

    const accepted = await api("PATCH", `/personnel/${SEED_MANAGER_ID}`, {
      cookie: admin.cookie,
      body: { role: "staff" },
    });
    expect(accepted.status).toBe(200);
    expect((await readJson<PersonnelView>(accepted)).role).toBe("staff");
  });

  it("product_ids tidak boleh dikirim lewat PATCH", async () => {
    const admin = await createTestActor({ role: "staff", isAdmin: true });
    const product = await insertProduct();

    const response = await api("PATCH", `/personnel/${SEED_MANAGER_ID}`, {
      cookie: admin.cookie,
      body: { product_ids: [product] },
    });

    expect(response.status).toBe(400);
    expect((await readJson<ErrorBody>(response)).error.fields).toHaveProperty(
      "product_ids",
    );
  });

  it("tanpa perubahan nilai tidak menulis audit", async () => {
    const admin = await createTestActor({ role: "staff", isAdmin: true });
    const auditBefore = await auditRowsFor("personnel", SEED_MANAGER_ID);

    const response = await api("PATCH", `/personnel/${SEED_MANAGER_ID}`, {
      cookie: admin.cookie,
      body: { full_name: "Rizki Ardiansyah" },
    });

    expect(response.status).toBe(200);
    expect(await auditRowsFor("personnel", SEED_MANAGER_ID)).toEqual(
      auditBefore,
    );
  });

  it("perubahan dicatat di audit dengan nilai sebelum dan sesudah", async () => {
    const admin = await createTestActor({ role: "staff", isAdmin: true });

    await api("PATCH", `/personnel/${SEED_MANAGER_ID}`, {
      cookie: admin.cookie,
      body: { short_name: "Ardi Baru" },
    });

    const rows = await auditRowsFor("personnel", SEED_MANAGER_ID);
    const update = rows.find((row) => row.action === "update");
    expect(update?.source).toBe("manual");
    expect(JSON.parse(update?.changesJson ?? "{}")).toEqual({
      before: { short_name: "Ardi" },
      after: { short_name: "Ardi Baru" },
    });
  });

  it("staff yang resign diaktifkan lagi tanpa produk dan tanpa keanggotaan baru (MT-10)", async () => {
    const admin = await createTestActor({ role: "staff", isAdmin: true });
    const productA = await insertProduct({ name: "Veeam" });

    const created = await api("POST", "/personnel", {
      cookie: admin.cookie,
      body: {
        full_name: "Sandika Virgo",
        short_name: "Virgo",
        email: "virgo@berca.co.id",
        role: "staff",
        title: "TPS",
        tenant_id: FIRST_TENANT_ID,
        product_ids: [productA],
      },
    });
    expect(created.status).toBe(201);
    const virgoId = (await readJson<PersonnelView>(created)).id;

    const deactivated = await api("PATCH", `/personnel/${virgoId}`, {
      cookie: admin.cookie,
      body: { active: false },
    });
    expect(deactivated.status).toBe(200);
    const membershipsBefore = await membershipRows(virgoId);

    const reactivated = await api("PATCH", `/personnel/${virgoId}`, {
      cookie: admin.cookie,
      body: { active: true },
    });
    expect(reactivated.status).toBe(200);
    expect(await readJson<PersonnelView>(reactivated)).toMatchObject({
      active: true,
      product_ids: [],
    });
    const membershipsAfter = await membershipRows(virgoId);
    expect(membershipsAfter).toHaveLength(membershipsBefore.length);
    expect(membershipsAfter.filter((m) => m.active)).toEqual([]);
  });

  it("personnel tidak ditemukan dibalas 404", async () => {
    const admin = await createTestActor({ role: "staff", isAdmin: true });
    const response = await api("PATCH", "/personnel/psn_tidak_ada", {
      cookie: admin.cookie,
      body: { full_name: "Tidak Ada" },
    });
    expect(response.status).toBe(404);
  });
});
