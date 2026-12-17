// Import Funnel dari XLSX/CSV: pratinjau (tanpa menulis), simpan per potongan
// (buat / update / lewati), izin per peran, batas request, dan scope Tenant.
import { env } from "cloudflare:workers";
import { count, eq } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import type { ImportRawRow } from "../../shared/project-import";
import { FIRST_TENANT_ID } from "../../shared/tenant";
import type {
  ImportCommitResponse,
  ImportPreviewResponse,
  ProjectDetailView,
} from "../../shared/types";
import { getDb, schema } from "../../worker/db/client";
import { api, type ErrorBody, readJson } from "../helpers/api";
import { createTestActor, type TestActor } from "../helpers/create-test-actor";
import {
  createCustomerFor,
  createSalesFor,
  expectCacheConsistent,
  readDetail,
} from "../helpers/project-fixtures";
import {
  assignProducts,
  auditRowsFor,
  insertProduct,
} from "../helpers/seed-data";
import { insertTenant } from "../helpers/tenant-fixtures";
import { AUTH_WARMUP_TIMEOUT_MS, warmUpAuth } from "../helpers/warm-up-auth";

beforeAll(warmUpAuth, AUTH_WARMUP_TIMEOUT_MS);

type Setup = {
  staff: TestActor;
  productName: string;
  productId: string;
  customerName: string;
  salesName: string;
};

/** Staff dengan satu produk, satu customer, dan satu sales (divisi CI) yang sudah ada. */
async function setup(options: { supervisorId?: string } = {}): Promise<Setup> {
  const staff = await createTestActor({
    role: "staff",
    supervisorId: options.supervisorId,
  });
  const productName = `Prod ${crypto.randomUUID().slice(0, 8)}`;
  const productId = await insertProduct({ name: productName });
  await assignProducts(staff.actor.personnelId, [productId]);
  const customerName = `Cust ${crypto.randomUUID().slice(0, 8)}`;
  await createCustomerFor(staff, customerName);
  const salesId = await createSalesFor(staff);
  const [sales] = await getDb(env)
    .select({ name: schema.salesPeople.name })
    .from(schema.salesPeople)
    .where(eq(schema.salesPeople.id, salesId));
  return {
    staff,
    productName,
    productId,
    customerName,
    salesName: sales?.name ?? "",
  };
}

function rowOf(s: Setup, extra: ImportRawRow = {}): ImportRawRow {
  return {
    customer: s.customerName,
    owner_email: s.staff.actor.email,
    products: s.productName,
    sales: s.salesName,
    deal_value: "1500000",
    deal_currency: "IDR",
    ...extra,
  };
}

async function preview(
  actor: TestActor,
  rows: ImportRawRow[],
  extra: Record<string, unknown> = {},
): Promise<Response> {
  return api("POST", "/projects/import/preview", {
    cookie: actor.cookie,
    body: { rows, ...extra },
  });
}

async function previewOk(
  actor: TestActor,
  rows: ImportRawRow[],
): Promise<ImportPreviewResponse> {
  const response = await preview(actor, rows);
  expect(response.status).toBe(200);
  return readJson<ImportPreviewResponse>(response);
}

type CommitItem = {
  index: number;
  row: ImportRawRow;
  action: "create" | "update" | "skip";
};

async function commit(
  actor: TestActor,
  rows: CommitItem[],
  extra: Record<string, unknown> = {},
): Promise<Response> {
  return api("POST", "/projects/import/commit", {
    cookie: actor.cookie,
    body: { rows, ...extra },
  });
}

async function commitOk(
  actor: TestActor,
  rows: CommitItem[],
): Promise<ImportCommitResponse> {
  const response = await commit(actor, rows);
  expect(response.status).toBe(200);
  return readJson<ImportCommitResponse>(response);
}

async function tableCount(
  table: typeof schema.projects | typeof schema.customers,
): Promise<number> {
  const [row] = await getDb(env).select({ n: count() }).from(table);
  return row?.n ?? 0;
}

function errorsOf(result: ImportPreviewResponse, index = 0): string {
  return (result.rows[index]?.errors ?? []).join(" | ");
}

describe("POST /api/projects/import/preview", () => {
  it("baris valid (customer, produk, sales sudah ada) berstatus new dengan ringkasan", async () => {
    const s = await setup();
    const result = await previewOk(s.staff, [
      rowOf(s, { stages: "Presentation, POC", funnel_status: "Commit" }),
    ]);
    expect(result.counts).toEqual({ new: 1, match: 0, error: 0 });
    const row = result.rows[0];
    expect(row?.status).toBe("new");
    expect(row?.errors).toEqual([]);
    expect(row?.notes).toEqual([]);
    expect(row?.summary?.customer).toBe(s.customerName);
    expect(row?.summary?.owner).toBe(s.staff.actor.fullName);
    expect(row?.summary?.products).toEqual([s.productName]);
    expect(row?.summary?.stages).toEqual(["Presentation", "POC"]);
    expect(row?.summary?.funnel_status).toBe("Commit");
  });

  it("customer belum ada tetap new, dengan catatan akan dibuat", async () => {
    const s = await setup();
    const name = `Baru ${crypto.randomUUID().slice(0, 8)}`;
    const result = await previewOk(s.staff, [rowOf(s, { customer: name })]);
    expect(result.rows[0]?.status).toBe("new");
    expect(result.rows[0]?.notes.join(" ")).toContain(
      `Customer baru "${name}" akan dibuat`,
    );
  });

  it("produk yang belum dipegang pemilik ditolak", async () => {
    const s = await setup();
    const foreign = await insertProduct({
      name: `Asing ${crypto.randomUUID().slice(0, 8)}`,
    });
    expect(foreign).toBeTruthy();
    const rows = await getDb(env)
      .select({ name: schema.products.name })
      .from(schema.products)
      .where(eq(schema.products.id, foreign));
    const result = await previewOk(s.staff, [
      rowOf(s, { products: rows[0]?.name ?? "" }),
    ]);
    expect(result.rows[0]?.status).toBe("error");
    expect(errorsOf(result)).toContain("belum dipegang");
    expect(result.counts.error).toBe(1);
  });

  it("produk yang tidak ada ditolak", async () => {
    const s = await setup();
    const result = await previewOk(s.staff, [
      rowOf(s, { products: "Produk Tidak Ada" }),
    ]);
    expect(errorsOf(result)).toContain("tidak ada atau nonaktif");
  });

  it("staff tidak bisa mengimpor atas nama staff lain", async () => {
    const s = await setup();
    const other = await createTestActor({ role: "staff" });
    const result = await previewOk(s.staff, [
      rowOf(s, { owner_email: other.actor.email }),
    ]);
    expect(result.rows[0]?.status).toBe("error");
    expect(errorsOf(result)).toContain("atas nama sendiri");
  });

  it("email pemilik tidak dikenal ditolak", async () => {
    const s = await setup();
    const result = await previewOk(s.staff, [
      rowOf(s, { owner_email: "tidak.ada@berca.co.id" }),
    ]);
    expect(errorsOf(result)).toContain("bukan staff aktif");
  });

  it("deal value, mata uang, tanggal, stage, dan status yang salah menghasilkan pesan error", async () => {
    const s = await setup();
    const result = await previewOk(s.staff, [
      rowOf(s, { deal_value: "-5" }),
      rowOf(s, { deal_currency: "EUR" }),
      rowOf(s, { poc_start: "31/02/2026" }),
      rowOf(s, { poc_start: "2026-05-10", poc_end: "2026-05-01" }),
      rowOf(s, { stages: "Presentation, Negosiasi" }),
      rowOf(s, { funnel_status: "Setengah Jadi" }),
      rowOf(s, { bant_budget: "mungkin" }),
      rowOf(s, { poc_result: "Entah" }),
    ]);
    expect(result.counts.error).toBe(8);
    expect(errorsOf(result, 0)).toContain("Deal value harus angka positif");
    expect(errorsOf(result, 1)).toContain("Mata uang harus IDR atau USD");
    expect(errorsOf(result, 2)).toContain("POC mulai bukan tanggal");
    expect(errorsOf(result, 3)).toContain("POC selesai lebih awal");
    expect(errorsOf(result, 4)).toContain("Stage tidak dikenal: Negosiasi");
    expect(errorsOf(result, 5)).toContain("Status funnel tidak dikenal");
    expect(errorsOf(result, 6)).toContain("BANT budget harus Ya atau Tidak");
    expect(errorsOf(result, 7)).toContain(
      "Hasil POC harus Success atau Failed",
    );
  });

  it("Close Won dan Close Lost sekaligus ditolak", async () => {
    const s = await setup();
    const result = await previewOk(s.staff, [
      rowOf(s, { stages: "Close Won, Close Lost" }),
    ]);
    expect(result.rows[0]?.status).toBe("error");
    expect(errorsOf(result)).toContain("Close Won atau Close Lost");
  });

  it("sales belum terdaftar tanpa divisi ditolak; dengan divisi aktif menjadi catatan sales baru", async () => {
    const s = await setup();
    const name = `Sales Baru ${crypto.randomUUID().slice(0, 8)}`;
    const result = await previewOk(s.staff, [
      rowOf(s, { sales: name }),
      rowOf(s, { sales: name, sales_division: "ERI" }),
      rowOf(s, { sales: name, sales_division: "ZZZ" }),
    ]);
    expect(result.rows[0]?.status).toBe("error");
    expect(errorsOf(result, 0)).toContain("belum terdaftar");
    expect(result.rows[1]?.status).toBe("new");
    expect(result.rows[1]?.notes.join(" ")).toContain("Sales baru");
    expect(errorsOf(result, 2)).toContain("tidak dikenal");
  });

  it("pratinjau tidak menulis apa pun ke database", async () => {
    const s = await setup();
    const beforeProjects = await tableCount(schema.projects);
    const beforeCustomers = await tableCount(schema.customers);
    const beforeAudit = (
      await getDb(env).select({ n: count() }).from(schema.auditLog)
    )[0]?.n;
    const result = await previewOk(s.staff, [
      rowOf(s),
      rowOf(s, { customer: `Baru ${crypto.randomUUID().slice(0, 8)}` }),
      rowOf(s, { deal_value: "abc" }),
    ]);
    expect(result.counts).toEqual({ new: 2, match: 0, error: 1 });
    expect(await tableCount(schema.projects)).toBe(beforeProjects);
    expect(await tableCount(schema.customers)).toBe(beforeCustomers);
    expect(
      (await getDb(env).select({ n: count() }).from(schema.auditLog))[0]?.n,
    ).toBe(beforeAudit);
  });

  it("project dengan customer, pemilik, dan produk sama berstatus match", async () => {
    const s = await setup();
    const created = await commitOk(s.staff, [
      { index: 0, row: rowOf(s), action: "create" },
    ]);
    const projectId = created.results[0]?.project_id;
    expect(projectId).toBeTruthy();

    const result = await previewOk(s.staff, [rowOf(s)]);
    expect(result.counts).toEqual({ new: 0, match: 1, error: 0 });
    expect(result.rows[0]?.status).toBe("match");
    expect(result.rows[0]?.match?.id).toBe(projectId);
    expect(result.rows[0]?.match?.customer_name).toBe(s.customerName);
    expect(result.rows[0]?.match?.owner_short_name).toBe(
      s.staff.actor.shortName,
    );
  });
});

describe("POST /api/projects/import/commit: buat", () => {
  it("membuat project, stage, status funnel, dan audit", async () => {
    const s = await setup();
    const response = await commitOk(s.staff, [
      {
        index: 3,
        action: "create",
        row: rowOf(s, {
          stages: "Presentation, POC",
          funnel_status: "Commit",
          notes: "Dari import",
          bant_budget: "Ya",
          deal_currency: "USD",
          deal_value: "75.000",
        }),
      },
    ]);
    const result = response.results[0];
    expect(result?.status).toBe("created");
    expect(result?.index).toBe(3);
    expect(result?.message).toBeNull();
    const id = result?.project_id as string;

    const detail: ProjectDetailView = await expectCacheConsistent(s.staff, id);
    expect(detail.current_stage).toBe("poc");
    expect(detail.funnel_status).toBe("commit");
    expect(detail.stages.map((st) => st.stage).sort()).toEqual([
      "poc",
      "presentation",
    ]);
    expect(detail.notes).toBe("Dari import");
    expect(detail.deal_value).toBe(75000);
    expect(detail.deal_currency).toBe("USD");
    expect(detail.owner.id).toBe(s.staff.actor.personnelId);

    const audit = await auditRowsFor("project", id);
    expect(audit.length).toBeGreaterThan(0);
  });

  it("customer baru dibuat lewat find-or-create dan dipakai ulang oleh baris berikutnya", async () => {
    const s = await setup();
    const name = `Customer Impor ${crypto.randomUUID().slice(0, 8)}`;
    const before = await tableCount(schema.customers);
    const response = await commitOk(s.staff, [
      { index: 0, row: rowOf(s, { customer: name }), action: "create" },
      {
        index: 1,
        row: rowOf(s, { customer: name.toUpperCase() }),
        action: "create",
      },
    ]);
    expect(response.results.map((r) => r.status)).toEqual([
      "created",
      "created",
    ]);
    expect(await tableCount(schema.customers)).toBe(before + 1);
  });

  it("sales baru dibuat di divisi yang diisi", async () => {
    const s = await setup();
    const name = `Sales Impor ${crypto.randomUUID().slice(0, 8)}`;
    const response = await commitOk(s.staff, [
      {
        index: 0,
        row: rowOf(s, { sales: name, sales_division: "ERI" }),
        action: "create",
      },
    ]);
    expect(response.results[0]?.status).toBe("created");
    const rows = await getDb(env)
      .select({ divisionId: schema.salesPeople.divisionId })
      .from(schema.salesPeople)
      .where(eq(schema.salesPeople.name, name));
    expect(rows).toHaveLength(1);
    expect(rows[0]?.divisionId).toBe("div_eri");
  });

  it("baris tidak valid dalam satu potongan menjadi error, baris lain tetap tersimpan", async () => {
    const s = await setup();
    const before = await tableCount(schema.projects);
    const response = await commitOk(s.staff, [
      { index: 0, row: rowOf(s), action: "create" },
      { index: 1, row: rowOf(s, { deal_value: "abc" }), action: "create" },
      {
        index: 2,
        row: rowOf(s, {
          customer: `Lain ${crypto.randomUUID().slice(0, 8)}`,
        }),
        action: "create",
      },
    ]);
    expect(response.results.map((r) => r.status)).toEqual([
      "created",
      "error",
      "created",
    ]);
    expect(response.results[1]?.message).toContain(
      "Deal value harus angka positif",
    );
    expect(response.results[1]?.project_id).toBeNull();
    expect(await tableCount(schema.projects)).toBe(before + 2);
  });
});

describe("POST /api/projects/import/commit: update dan lewati", () => {
  async function seeded() {
    const s = await setup();
    const created = await commitOk(s.staff, [
      {
        index: 0,
        action: "create",
        row: rowOf(s, {
          stages: "Presentation",
          notes: "Awal",
          deal_value: "1000",
        }),
      },
    ]);
    return { s, id: created.results[0]?.project_id as string };
  }

  it("update pada match memperbarui field dan menambah stage serta produk", async () => {
    const { s, id } = await seeded();
    const before = await readDetail(s.staff, id);
    const extraName = `Tambahan ${crypto.randomUUID().slice(0, 8)}`;
    const extraId = await insertProduct({ name: extraName });
    await assignProducts(s.staff.actor.personnelId, [extraId]);

    // Produk lama tetap di baris supaya project cocok; produk baru ditambahkan.
    const response = await commitOk(s.staff, [
      {
        index: 0,
        action: "update",
        row: rowOf(s, {
          products: `${s.productName}, ${extraName}`,
          stages: "Demo Solution",
          notes: "Diperbarui",
          deal_value: "2500000",
        }),
      },
    ]);
    expect(response.results[0]).toMatchObject({
      status: "updated",
      project_id: id,
    });

    const after = await expectCacheConsistent(s.staff, id);
    expect(after.deal_value).toBe(2_500_000);
    expect(after.notes).toBe("Diperbarui");
    expect(after.product_ids.sort()).toEqual(
      [...before.product_ids, extraId].sort(),
    );
    expect(after.stages.map((st) => st.stage).sort()).toEqual([
      "demo_solution",
      "presentation",
    ]);
    // Riwayat stage lama tidak dihapus dan tanggalnya tetap.
    const oldStage = before.stages.find((st) => st.stage === "presentation");
    expect(after.stages.find((st) => st.stage === "presentation")?.date).toBe(
      oldStage?.date,
    );
    expect(after.current_stage).toBe("demo_solution");
  });

  it("update tanpa stage di file tidak menghapus stage yang sudah ada", async () => {
    const { s, id } = await seeded();
    const response = await commitOk(s.staff, [
      { index: 0, action: "update", row: rowOf(s, { notes: "Hanya catatan" }) },
    ]);
    expect(response.results[0]?.status).toBe("updated");
    const after = await readDetail(s.staff, id);
    expect(after.stages.map((st) => st.stage)).toEqual(["presentation"]);
    expect(after.notes).toBe("Hanya catatan");
  });

  it("aksi skip menghasilkan skipped dan tidak mengubah apa pun", async () => {
    const { s, id } = await seeded();
    const before = await readDetail(s.staff, id);
    const response = await commitOk(s.staff, [
      {
        index: 7,
        action: "skip",
        row: rowOf(s, { notes: "Tidak boleh masuk", deal_value: "999" }),
      },
    ]);
    expect(response.results[0]).toMatchObject({
      index: 7,
      status: "skipped",
      project_id: null,
    });
    const after = await readDetail(s.staff, id);
    expect(after.notes).toBe(before.notes);
    expect(after.deal_value).toBe(before.deal_value);
    expect(after.updated_at).toBe(before.updated_at);
  });

  it("update tanpa project yang cocok menghasilkan error", async () => {
    const s = await setup();
    const response = await commitOk(s.staff, [
      { index: 0, action: "update", row: rowOf(s) },
    ]);
    expect(response.results[0]?.status).toBe("error");
    expect(response.results[0]?.message).toContain("tidak ditemukan lagi");
  });
});

describe("izin per peran", () => {
  it("atasan bisa mengimpor atas nama bawahan, tetapi tidak untuk staff di luar jangkauannya", async () => {
    const manager = await createTestActor({ role: "manager" });
    const sub = await setup({ supervisorId: manager.actor.personnelId });
    const outsider = await setup();

    const preview1 = await previewOk(manager, [rowOf(sub), rowOf(outsider)]);
    expect(preview1.rows[0]?.status).toBe("new");
    expect(preview1.rows[1]?.status).toBe("error");
    expect(errorsOf(preview1, 1)).toContain("bukan Anda atau bawahan Anda");

    const response = await commitOk(manager, [
      { index: 0, row: rowOf(sub), action: "create" },
      { index: 1, row: rowOf(outsider), action: "create" },
    ]);
    expect(response.results[0]?.status).toBe("created");
    expect(response.results[1]?.status).toBe("error");
    const detail = await readDetail(
      manager,
      response.results[0]?.project_id as string,
    );
    expect(detail.owner.id).toBe(sub.staff.actor.personnelId);
  });

  it("pengguna tanpa sesi ditolak", async () => {
    const response = await api("POST", "/projects/import/preview", {
      body: { rows: [{ customer: "x" }] },
    });
    expect(response.status).toBe(401);
  });
});

describe("batas request", () => {
  it("pratinjau tanpa baris dibalas 400", async () => {
    const s = await setup();
    const response = await preview(s.staff, []);
    expect(response.status).toBe(400);
    const body = await readJson<ErrorBody>(response);
    expect(body.error.code).toBe("validation");
  });

  it("simpan dengan 51 baris dibalas 400", async () => {
    const s = await setup();
    const rows: CommitItem[] = Array.from({ length: 51 }, (_, index) => ({
      index,
      row: rowOf(s),
      action: "skip",
    }));
    const response = await commit(s.staff, rows);
    expect(response.status).toBe(400);
  });

  it("simpan dengan tepat 50 baris diterima", async () => {
    const s = await setup();
    const rows: CommitItem[] = Array.from({ length: 50 }, (_, index) => ({
      index,
      row: rowOf(s),
      action: "skip",
    }));
    const response = await commit(s.staff, rows);
    expect(response.status).toBe(200);
  });

  it("pratinjau dengan 501 baris dibalas 400", async () => {
    const s = await setup();
    const response = await preview(
      s.staff,
      Array.from({ length: 501 }, () => rowOf(s)),
    );
    expect(response.status).toBe(400);
  });
});

describe("scope Tenant", () => {
  it("tenant_id yang bukan keanggotaan actor ditolak dan tidak menulis apa pun", async () => {
    const s = await setup();
    const foreignTenant = await insertTenant();
    const before = await tableCount(schema.projects);

    const p = await preview(s.staff, [rowOf(s)], { tenant_id: foreignTenant });
    expect(p.status).toBe(400);
    expect((await readJson<ErrorBody>(p)).error.fields?.tenant_id).toBeTruthy();

    const c = await commit(
      s.staff,
      [{ index: 0, row: rowOf(s), action: "create" }],
      { tenant_id: foreignTenant },
    );
    expect(c.status).toBe(400);
    expect(await tableCount(schema.projects)).toBe(before);
  });

  it("anggota dua tim wajib memilih tim", async () => {
    const tenantB = await insertTenant();
    const staff = await createTestActor({
      role: "staff",
      memberships: [{ tenantId: FIRST_TENANT_ID }, { tenantId: tenantB }],
    });
    const response = await preview(staff, [{ customer: "x" }]);
    expect(response.status).toBe(400);
  });

  it("owner dari tim lain tidak dikenali pada tim tujuan", async () => {
    const tenantB = await insertTenant();
    const s = await setup();
    const inB = await createTestActor({
      role: "staff",
      memberships: [{ tenantId: tenantB }],
    });
    const result = await previewOk(s.staff, [
      rowOf(s, { owner_email: inB.actor.email }),
    ]);
    expect(errorsOf(result)).toContain("bukan staff aktif di tim ini");
  });
});
