import { beforeAll, describe, expect, it } from "vitest";
import { FIRST_TENANT_ID } from "../../shared/tenant";
import type {
  DivisionView,
  PersonnelView,
  ProductView,
} from "../../shared/types";
import { api, readJson } from "../helpers/api";
import { createTestActor } from "../helpers/create-test-actor";
import {
  allAuditRows,
  assignProducts,
  auditRowsFor,
  insertProduct,
} from "../helpers/seed-data";
import { AUTH_WARMUP_TIMEOUT_MS, warmUpAuth } from "../helpers/warm-up-auth";

beforeAll(warmUpAuth, AUTH_WARMUP_TIMEOUT_MS);

const SEED_MANAGER_ID = "psn_rizki_ardiansyah";

// Setiap penulisan yang berhasil menambah tepat satu baris audit dengan
// `source = manual`, entity dan action yang benar, serta actor pemanggil.
describe("audit_log: setiap penulisan yang berhasil (Requirement 14.3)", () => {
  it("create personnel", async () => {
    const admin = await createTestActor({ role: "staff", isAdmin: true });
    const product = await insertProduct();

    const response = await api("POST", "/personnel", {
      cookie: admin.cookie,
      body: {
        full_name: "Endra YP",
        short_name: "Endra",
        email: "endra@berca.co.id",
        role: "staff",
        tenant_id: FIRST_TENANT_ID,
        product_ids: [product],
      },
    });

    const created = await readJson<PersonnelView>(response);
    const rows = await auditRowsFor("personnel", created.id);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      action: "create",
      source: "manual",
      actorPersonnelId: admin.actor.personnelId,
    });
  });

  it("update personnel (PATCH)", async () => {
    const admin = await createTestActor({ role: "staff", isAdmin: true });

    await api("PATCH", `/personnel/${SEED_MANAGER_ID}`, {
      cookie: admin.cookie,
      body: { title: "Manajer TPS" },
    });

    const rows = await auditRowsFor("personnel", SEED_MANAGER_ID);
    expect(rows.map((row) => row.action)).toEqual(["update"]);
    expect(rows[0]?.source).toBe("manual");
  });

  it("penugasan produk (PUT) menulis satu baris update pada personnel", async () => {
    const manager = await createTestActor({ role: "manager" });
    const staff = await createTestActor({ role: "staff" });
    const product = await insertProduct();

    await api("PUT", `/personnel/${staff.actor.personnelId}/products`, {
      cookie: manager.cookie,
      body: { product_ids: [product] },
    });

    const rows = await auditRowsFor("personnel", staff.actor.personnelId);
    expect(rows.map((row) => row.action)).toEqual(["update"]);
    expect(rows[0]?.source).toBe("manual");
    expect(rows[0]?.actorPersonnelId).toBe(manager.actor.personnelId);
  });

  it("create, update, dan delete produk", async () => {
    const manager = await createTestActor({ role: "manager" });

    const created = await readJson<ProductView>(
      await api("POST", "/products", {
        cookie: manager.cookie,
        body: { name: "Trellix" },
      }),
    );
    await api("PATCH", `/products/${created.id}`, {
      cookie: manager.cookie,
      body: { color: "#112233" },
    });
    await api("DELETE", `/products/${created.id}`, { cookie: manager.cookie });

    const rows = await auditRowsFor("product", created.id);
    expect(rows.map((row) => row.action)).toEqual([
      "create",
      "update",
      "delete",
    ]);
    expect(rows.every((row) => row.source === "manual")).toBe(true);
  });

  it("create dan update divisi", async () => {
    const admin = await createTestActor({ role: "staff", isAdmin: true });

    const created = await readJson<DivisionView>(
      await api("POST", "/divisions", {
        cookie: admin.cookie,
        body: { code: "PM", name: "Pemasaran" },
      }),
    );
    await api("PATCH", `/divisions/${created.id}`, {
      cookie: admin.cookie,
      body: { name: "Pemasaran Baru" },
    });

    const rows = await auditRowsFor("division", created.id);
    expect(rows.map((row) => row.action)).toEqual(["create", "update"]);
    expect(rows.every((row) => row.source === "manual")).toBe(true);
  });
});

// Penulisan yang ditolak tidak boleh meninggalkan baris audit.
describe("audit_log: penulisan yang ditolak tidak meninggalkan jejak", () => {
  it("nama produk ganda, hapus produk yang terpakai, dan admin terakhir tidak menambah audit", async () => {
    const admin = await createTestActor({ role: "staff", isAdmin: true });
    const staff = await createTestActor({ role: "staff" });
    const used = await insertProduct({ name: "Veeam" });
    await assignProducts(staff.actor.personnelId, [used]);
    // Admin seed dinonaktifkan dulu supaya `admin` menjadi admin aktif terakhir.
    const deactivateSeed = await api("PATCH", "/personnel/psn_rizki_soeharto", {
      cookie: admin.cookie,
      body: { active: false },
    });
    expect(deactivateSeed.status).toBe(200);
    const before = (await allAuditRows()).length;

    const duplicate = await api("POST", "/products", {
      cookie: admin.cookie,
      body: { name: "VEEAM" },
    });
    const inUse = await api("DELETE", `/products/${used}`, {
      cookie: admin.cookie,
    });
    const lastAdmin = await api(
      "PATCH",
      `/personnel/${admin.actor.personnelId}`,
      { cookie: admin.cookie, body: { active: false } },
    );

    expect([duplicate.status, inUse.status, lastAdmin.status]).toEqual([
      409, 409, 409,
    ]);
    expect((await allAuditRows()).length).toBe(before);
  });
});
