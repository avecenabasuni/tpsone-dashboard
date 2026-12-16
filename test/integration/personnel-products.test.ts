import { beforeAll, describe, expect, it } from "vitest";
import type { PersonnelView } from "../../shared/types";
import { api, type ErrorBody, readJson } from "../helpers/api";
import { createTestActor } from "../helpers/create-test-actor";
import {
  allAuditRows,
  assignProducts,
  auditRowsFor,
  insertProduct,
  personnelProductIds,
} from "../helpers/seed-data";
import { AUTH_WARMUP_TIMEOUT_MS, warmUpAuth } from "../helpers/warm-up-auth";

const STAFF_MESSAGE = "Staff wajib memegang minimal 1 produk.";

beforeAll(warmUpAuth, AUTH_WARMUP_TIMEOUT_MS);

function putProducts(
  cookie: string,
  personnelId: string,
  productIds: string[],
) {
  return api("PUT", `/personnel/${personnelId}/products`, {
    cookie,
    body: { product_ids: productIds },
  });
}

describe("PUT /api/personnel/:id/products: hak akses (Requirement 2.8, 3.5)", () => {
  it("staff boleh mengatur produknya sendiri, tetapi ditolak 403 untuk orang lain", async () => {
    const staff = await createTestActor({ role: "staff" });
    const other = await createTestActor({ role: "staff" });
    const product = await insertProduct();
    const extra = await insertProduct();
    await assignProducts(staff.actor.personnelId, [product]);
    await assignProducts(other.actor.personnelId, [product]);

    const own = await putProducts(staff.cookie, staff.actor.personnelId, [
      product,
      extra,
    ]);
    expect(own.status).toBe(200);
    expect(await personnelProductIds(staff.actor.personnelId)).toEqual(
      [extra, product].sort(),
    );

    const auditBefore = (await allAuditRows()).length;
    const toOther = await putProducts(staff.cookie, other.actor.personnelId, [
      extra,
    ]);
    expect(toOther.status).toBe(403);
    expect((await readJson<ErrorBody>(toOther)).error.code).toBe("forbidden");
    expect(await personnelProductIds(other.actor.personnelId)).toEqual([
      product,
    ]);
    expect((await allAuditRows()).length).toBe(auditBefore);
  });

  it("staff tetap wajib memegang minimal 1 produk saat mengatur sendiri", async () => {
    const staff = await createTestActor({ role: "staff" });
    const product = await insertProduct();
    await assignProducts(staff.actor.personnelId, [product]);

    const response = await putProducts(
      staff.cookie,
      staff.actor.personnelId,
      [],
    );
    expect(response.status).toBe(400);
    expect(
      (await readJson<ErrorBody>(response)).error.fields?.product_ids,
    ).toBe(STAFF_MESSAGE);
  });

  it("manager boleh mengubah produk staff", async () => {
    const manager = await createTestActor({ role: "manager" });
    const staff = await createTestActor({ role: "staff" });
    const veeam = await insertProduct({ name: "Veeam" });
    const trellix = await insertProduct({ name: "Trellix" });

    const response = await putProducts(
      manager.cookie,
      staff.actor.personnelId,
      [veeam, trellix],
    );

    expect(response.status).toBe(200);
    const body = await readJson<PersonnelView>(response);
    expect([...body.product_ids].sort()).toEqual([trellix, veeam].sort());
    expect(await personnelProductIds(staff.actor.personnelId)).toEqual(
      [trellix, veeam].sort(),
    );
  });

  it("staff dengan is_admin boleh mengubah produknya sendiri", async () => {
    const admin = await createTestActor({ role: "staff", isAdmin: true });
    const product = await insertProduct();

    const response = await putProducts(admin.cookie, admin.actor.personnelId, [
      product,
    ]);

    expect(response.status).toBe(200);
    expect((await readJson<PersonnelView>(response)).product_ids).toEqual([
      product,
    ]);
  });

  it("personnel tidak ditemukan dibalas 404", async () => {
    const manager = await createTestActor({ role: "manager" });
    const response = await putProducts(manager.cookie, "psn_tidak_ada", []);
    expect(response.status).toBe(404);
    expect((await readJson<ErrorBody>(response)).error.code).toBe("not_found");
  });
});

describe("PUT /api/personnel/:id/products: aturan produk", () => {
  it("staff tanpa produk aktif ditolak 400 dengan pesan baku", async () => {
    const manager = await createTestActor({ role: "manager" });
    const staff = await createTestActor({ role: "staff" });
    const product = await insertProduct();
    await assignProducts(staff.actor.personnelId, [product]);

    const response = await putProducts(
      manager.cookie,
      staff.actor.personnelId,
      [],
    );

    expect(response.status).toBe(400);
    const body = await readJson<ErrorBody>(response);
    expect(body.error.code).toBe("validation");
    expect(body.error.fields?.product_ids).toBe(STAFF_MESSAGE);
    expect(await personnelProductIds(staff.actor.personnelId)).toEqual([
      product,
    ]);
  });

  it("manager boleh tanpa produk", async () => {
    const manager = await createTestActor({ role: "manager" });
    const product = await insertProduct();
    await assignProducts(manager.actor.personnelId, [product]);

    const response = await putProducts(
      manager.cookie,
      manager.actor.personnelId,
      [],
    );

    expect(response.status).toBe(200);
    expect((await readJson<PersonnelView>(response)).product_ids).toEqual([]);
  });

  it("produk baru yang nonaktif ditolak 400 dan tidak menulis apa pun", async () => {
    const manager = await createTestActor({ role: "manager" });
    const staff = await createTestActor({ role: "staff" });
    const active = await insertProduct({ name: "Aktif" });
    const inactive = await insertProduct({ name: "Nonaktif", active: false });
    await assignProducts(staff.actor.personnelId, [active]);
    const auditBefore = (await allAuditRows()).length;

    const response = await putProducts(
      manager.cookie,
      staff.actor.personnelId,
      [active, inactive],
    );

    expect(response.status).toBe(400);
    expect((await readJson<ErrorBody>(response)).error.fields).toHaveProperty(
      "product_ids",
    );
    expect(await personnelProductIds(staff.actor.personnelId)).toEqual([
      active,
    ]);
    expect((await allAuditRows()).length).toBe(auditBefore);
  });

  it("produk lama yang sudah nonaktif tetap boleh dipertahankan", async () => {
    const manager = await createTestActor({ role: "manager" });
    const staff = await createTestActor({ role: "staff" });
    const oldInactive = await insertProduct({ name: "Lama", active: false });
    const active = await insertProduct({ name: "Baru" });
    await assignProducts(staff.actor.personnelId, [oldInactive, active]);

    const keep = await putProducts(manager.cookie, staff.actor.personnelId, [
      oldInactive,
      active,
    ]);
    expect(keep.status).toBe(200);

    // Tetap ditolak bila produk aktif tidak tersisa sama sekali.
    const onlyInactive = await putProducts(
      manager.cookie,
      staff.actor.personnelId,
      [oldInactive],
    );
    expect(onlyInactive.status).toBe(400);
    expect(
      (await readJson<ErrorBody>(onlyInactive)).error.fields?.product_ids,
    ).toBe(STAFF_MESSAGE);
  });

  it("produk yang tidak ada ditolak 400", async () => {
    const manager = await createTestActor({ role: "manager" });
    const staff = await createTestActor({ role: "staff" });

    const response = await putProducts(
      manager.cookie,
      staff.actor.personnelId,
      ["prd_tidak_ada"],
    );

    expect(response.status).toBe(400);
    expect((await readJson<ErrorBody>(response)).error.fields).toHaveProperty(
      "product_ids",
    );
  });

  it("mengganti penugasan melepas produk yang hilang dan menambah yang baru", async () => {
    const manager = await createTestActor({ role: "manager" });
    const staff = await createTestActor({ role: "staff" });
    const a = await insertProduct({ name: "A" });
    const b = await insertProduct({ name: "B" });
    const c = await insertProduct({ name: "C" });
    await assignProducts(staff.actor.personnelId, [a, b]);

    const response = await putProducts(
      manager.cookie,
      staff.actor.personnelId,
      [b, c],
    );

    expect(response.status).toBe(200);
    expect(await personnelProductIds(staff.actor.personnelId)).toEqual(
      [b, c].sort(),
    );
  });

  it("id produk yang duplikat diperlakukan sebagai satu", async () => {
    const manager = await createTestActor({ role: "manager" });
    const staff = await createTestActor({ role: "staff" });
    const product = await insertProduct();

    const response = await putProducts(
      manager.cookie,
      staff.actor.personnelId,
      [product, product],
    );

    expect(response.status).toBe(200);
    expect((await readJson<PersonnelView>(response)).product_ids).toEqual([
      product,
    ]);
  });

  it("body tanpa product_ids dibalas 400 dengan fields", async () => {
    const manager = await createTestActor({ role: "manager" });
    const staff = await createTestActor({ role: "staff" });

    const response = await api(
      "PUT",
      `/personnel/${staff.actor.personnelId}/products`,
      { cookie: manager.cookie, body: {} },
    );

    expect(response.status).toBe(400);
    const body = await readJson<ErrorBody>(response);
    expect(body.error.code).toBe("validation");
    expect(body.error.fields).toHaveProperty("product_ids");
    expect(body.error.requestId.length).toBeGreaterThan(0);
  });
});

describe("PUT /api/personnel/:id/products: audit", () => {
  it("tanpa perubahan, balas 200 dan tidak menambah audit", async () => {
    const manager = await createTestActor({ role: "manager" });
    const staff = await createTestActor({ role: "staff" });
    const product = await insertProduct();
    await assignProducts(staff.actor.personnelId, [product]);
    const auditBefore = (await allAuditRows()).length;

    const response = await putProducts(
      manager.cookie,
      staff.actor.personnelId,
      [product],
    );

    expect(response.status).toBe(200);
    expect((await allAuditRows()).length).toBe(auditBefore);
  });

  it("perubahan dicatat sebagai diff dengan source manual dan actor yang benar", async () => {
    const manager = await createTestActor({ role: "manager" });
    const staff = await createTestActor({ role: "staff" });
    const a = await insertProduct({ name: "A" });
    const b = await insertProduct({ name: "B" });
    await assignProducts(staff.actor.personnelId, [a]);

    await putProducts(manager.cookie, staff.actor.personnelId, [b]);

    const rows = await auditRowsFor("personnel", staff.actor.personnelId);
    expect(rows).toHaveLength(1);
    const [row] = rows;
    expect(row?.action).toBe("update");
    expect(row?.source).toBe("manual");
    expect(row?.actorPersonnelId).toBe(manager.actor.personnelId);
    expect(JSON.parse(row?.changesJson ?? "{}")).toEqual({
      product_ids: { added: [b], removed: [a] },
    });
  });
});
