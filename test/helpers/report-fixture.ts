// Fixture laporan bersama: dipakai test laporan dan test tool AI. Semua data
// ditulis lewat API sehingga angkanya sama dengan yang dilihat dashboard.
import { expect } from "vitest";
import { api, readJson } from "./api";
import { createTestActor, type TestActor } from "./create-test-actor";
import {
  addStage,
  createCustomerFor,
  createSalesFor,
  jakartaOffset,
  jakartaToday,
} from "./project-fixtures";
import { assignProducts, insertProduct } from "./seed-data";
/*
 * Fixture laporan. Semua angka di bawah dihitung manual dari data ini.
 * Scope: satu staff baru (tps = staff), sehingga data test lain tidak ikut terhitung.
 *
 * Project (owner = staff):
 *   P1  2 produk, deal 100.000.000. Stage: presentation 2026-05-05, poc 2026-05-20. Open.
 *   P2  1 produk, deal  50.000.000. Stage: presentation 2026-04-10, close_won 2026-05-31. Closed.
 *   P3  1 produk, deal  30.000.000. Stage: close_lost 2026-06-01. Closed.
 *   P4  1 produk, deal  20.000.000. Stage: poc 2026-04-20. poc_start 2026-04-01. Open.
 *
 * Aktivitas (personnel = staff, tidak terhubung ke project sejak v1.1.0):
 *   2026-04-29, 2026-05-04, 2026-05-06, 2026-05-15, 2026-06-02.
 *
 * Sertifikasi (personnel = staff):
 *   C1 training done 2026-05-10
 *   C2 certification pass 2026-05-20, expiry 2026-06-30
 *   C3 certification failed 2026-04-15
 *   C4 training ongoing 2026-05-25
 *   C5 training planned 2026-05-28
 *   C6 training done 2026-06-01
 *   C7 certification planned, tanggal hari ini, expiry hari ini + 30
 *   C8 certification planned, tanggal hari ini, expiry hari ini + 120
 */
export type Fixture = {
  staff: TestActor;
  projectIds: { p1: string; p2: string; p3: string; p4: string };
  certNames: { c7: string };
};

export async function createProjectFor(
  staff: TestActor,
  productIds: string[],
  body: Record<string, unknown> = {},
): Promise<string> {
  const customerId = await createCustomerFor(
    staff,
    `Customer ${crypto.randomUUID().slice(0, 8)}`,
  );
  const salesPersonId = await createSalesFor(staff);
  const response = await api("POST", "/projects", {
    cookie: staff.cookie,
    body: {
      customer_id: customerId,
      product_ids: productIds,
      sales_person_id: salesPersonId,
      ...body,
    },
  });
  expect(response.status).toBe(201);
  return (await readJson<{ id: string }>(response)).id;
}

/** Aktivitas TPS. Tidak terhubung ke project (v1.1.0). */
async function postActivity(staff: TestActor, date: string): Promise<void> {
  const response = await api("POST", "/activities", {
    cookie: staff.cookie,
    body: {
      type_id: "extra_miles",
      date,
      summary: "Aktivitas fixture laporan",
    },
  });
  expect(response.status).toBe(201);
}

async function postCert(
  staff: TestActor,
  body: Record<string, unknown>,
): Promise<void> {
  const response = await api("POST", "/certifications", {
    cookie: staff.cookie,
    body: { issuer: "Fixture", ...body },
  });
  expect(response.status).toBe(201);
}

export async function buildFixture(): Promise<Fixture> {
  const staff = await createTestActor({ role: "staff" });
  const products = await Promise.all([
    insertProduct(),
    insertProduct(),
    insertProduct(),
    insertProduct(),
    insertProduct(),
  ]);
  await assignProducts(staff.actor.personnelId, products);
  const [a = "", b = "", c = "", d = "", e = ""] = products;

  const p1 = await createProjectFor(staff, [a, b], {
    deal_value: 100_000_000,
    deal_currency: "USD",
  });
  await addStage(staff, p1, { stage: "presentation", date: "2026-05-05" });
  await addStage(staff, p1, { stage: "poc", date: "2026-05-20" });

  const p2 = await createProjectFor(staff, [c], {
    deal_value: 50_000_000,
    deal_currency: "USD",
  });
  await addStage(staff, p2, { stage: "presentation", date: "2026-04-10" });
  await addStage(staff, p2, { stage: "close_won", date: "2026-05-31" });

  const p3 = await createProjectFor(staff, [d], {
    deal_value: 30_000_000,
    deal_currency: "USD",
  });
  await addStage(staff, p3, { stage: "close_lost", date: "2026-06-01" });
  await postActivity(staff, "2026-05-15");

  const p4 = await createProjectFor(staff, [e], {
    deal_value: 20_000_000,
    deal_currency: "USD",
    poc_start: "2026-04-01",
  });
  await addStage(staff, p4, { stage: "poc", date: "2026-04-20" });

  await postActivity(staff, "2026-04-29");
  await postActivity(staff, "2026-05-04");
  await postActivity(staff, "2026-05-06");
  await postActivity(staff, "2026-06-02");

  await postCert(staff, {
    name: "C1",
    kind: "training",
    status: "done",
    date: "2026-05-10",
  });
  await postCert(staff, {
    name: "C2",
    kind: "certification",
    status: "pass",
    date: "2026-05-20",
    expiry: "2026-06-30",
  });
  await postCert(staff, {
    name: "C3",
    kind: "certification",
    status: "failed",
    date: "2026-04-15",
  });
  await postCert(staff, {
    name: "C4",
    kind: "training",
    status: "ongoing",
    date: "2026-05-25",
  });
  await postCert(staff, {
    name: "C5",
    kind: "training",
    status: "planned",
    date: "2026-05-28",
  });
  await postCert(staff, {
    name: "C6",
    kind: "training",
    status: "done",
    date: "2026-06-01",
  });
  await postCert(staff, {
    name: "C7",
    kind: "certification",
    status: "planned",
    date: jakartaToday(),
    expiry: jakartaOffset(30),
  });
  await postCert(staff, {
    name: "C8",
    kind: "certification",
    status: "planned",
    date: jakartaToday(),
    expiry: jakartaOffset(120),
  });

  return {
    staff,
    projectIds: { p1, p2, p3, p4 },
    certNames: { c7: "C7" },
  };
}
