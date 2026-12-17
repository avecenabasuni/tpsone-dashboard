// Fixture project dan stage untuk test integrasi. Semua penulisan lewat API,
// kecuali produk dan penugasan yang ditulis langsung ke D1 (`seed-data.ts`).
//
// Tanggal test dihitung relatif terhadap hari ini (Asia/Jakarta), karena server
// memakai `Date.now()` untuk `ctx.now`.
import { env } from "cloudflare:workers";
import { eq } from "drizzle-orm";
import { expect } from "vitest";
import { todayJakarta } from "../../shared/dates";
import { deriveStageState, type StageKey } from "../../shared/stages";
import type {
  CustomerView,
  FindOrCreateResult,
  ProjectDetailView,
  ProjectView,
  SalesPersonView,
} from "../../shared/types";
import { getDb, schema } from "../../worker/db/client";
import { api, readJson } from "./api";
import { createTestActor, type TestActor } from "./create-test-actor";
import { assignProducts, insertProduct } from "./seed-data";

/** Hari ini (Asia/Jakarta) menurut server. */
export function jakartaToday(): string {
  return todayJakarta(Date.now());
}

/** Tanggal bisnis `YYYY-MM-DD` sejauh `delta` hari dari hari ini (negatif = lampau). */
export function jakartaOffset(delta: number): string {
  const ms = Date.parse(`${jakartaToday()}T00:00:00Z`) + delta * 86_400_000;
  return new Date(ms).toISOString().slice(0, 10);
}

/** Sales baru di divisi CI dengan nama unik. Sales wajib untuk setiap project. */
export async function createSalesFor(actor: TestActor): Promise<string> {
  const response = await api("POST", "/sales-people", {
    cookie: actor.cookie,
    body: {
      name: `Sales ${crypto.randomUUID().slice(0, 8)}`,
      division_id: "div_ci",
    },
  });
  return (await readJson<FindOrCreateResult<SalesPersonView>>(response)).item
    .id;
}

export async function createCustomerFor(
  actor: TestActor,
  name: string,
): Promise<string> {
  const response = await api("POST", "/customers", {
    cookie: actor.cookie,
    body: { name },
  });
  return (await readJson<FindOrCreateResult<CustomerView>>(response)).item.id;
}

/**
 * Staff aktif dengan satu produk dan satu project miliknya. `body` menimpa
 * field project (misalnya `poc_start`).
 */
export async function createOwnedProject(
  options: { actor?: TestActor; body?: Record<string, unknown> } = {},
): Promise<{ staff: TestActor; productId: string; project: ProjectView }> {
  const staff = options.actor ?? (await createTestActor({ role: "staff" }));
  const productId = await insertProduct();
  await assignProducts(staff.actor.personnelId, [productId]);
  const customerId = await createCustomerFor(
    staff,
    `Customer ${crypto.randomUUID().slice(0, 8)}`,
  );
  const salesPersonId = await createSalesFor(staff);
  const response = await api("POST", "/projects", {
    cookie: staff.cookie,
    body: {
      customer_id: customerId,
      product_ids: [productId],
      sales_person_id: salesPersonId,
      ...options.body,
    },
  });
  if (response.status !== 201) {
    throw new Error(`Fixture project gagal: HTTP ${response.status}`);
  }
  return {
    staff,
    productId,
    project: await readJson<ProjectView>(response),
  };
}

export function addStage(
  actor: TestActor,
  projectId: string,
  body: Record<string, unknown>,
): Promise<Response> {
  return api("POST", `/projects/${projectId}/stages`, {
    cookie: actor.cookie,
    body,
  });
}

export function patchStage(
  actor: TestActor,
  projectId: string,
  stageId: string,
  body: Record<string, unknown>,
): Promise<Response> {
  return api("PATCH", `/projects/${projectId}/stages/${stageId}`, {
    cookie: actor.cookie,
    body,
  });
}

export function deleteStage(
  actor: TestActor,
  projectId: string,
  stageId: string,
): Promise<Response> {
  return api("DELETE", `/projects/${projectId}/stages/${stageId}`, {
    cookie: actor.cookie,
  });
}

export async function readDetail(
  actor: TestActor,
  projectId: string,
): Promise<ProjectDetailView> {
  const response = await api("GET", `/projects/${projectId}`, {
    cookie: actor.cookie,
  });
  return readJson<ProjectDetailView>(response);
}

/** Id event stage `stage` di project. Gagal jika stage belum tercatat. */
export function stageIdOf(detail: ProjectDetailView, stage: StageKey): string {
  const row = detail.stages.find((item) => item.stage === stage);
  if (!row) {
    throw new Error(`Stage ${stage} belum tercatat`);
  }
  return row.id;
}

/**
 * Memastikan `current_stage` dan `is_closed` di respons, dan di cache tabel
 * `projects`, sama dengan hasil `deriveStageState` dari daftar stage.
 * Status Dropped menutup deal tanpa stage penutup.
 */
export async function expectCacheConsistent(
  actor: TestActor,
  projectId: string,
): Promise<ProjectDetailView> {
  const detail = await readDetail(actor, projectId);
  const expected = deriveStageState(
    detail.stages.map((row) => ({ stage: row.stage, date: row.date })),
  );
  const isClosed = expected.is_closed || detail.funnel_status === "dropped";
  expect(detail.current_stage).toBe(expected.current_stage);
  expect(detail.is_closed).toBe(isClosed);

  const [row] = await getDb(env)
    .select({
      currentStage: schema.projects.currentStage,
      isClosed: schema.projects.isClosed,
      funnelStatus: schema.projects.funnelStatus,
    })
    .from(schema.projects)
    .where(eq(schema.projects.id, projectId));
  expect(row?.currentStage ?? null).toBe(expected.current_stage);
  expect(row?.isClosed).toBe(isClosed);
  expect(row?.funnelStatus).toBe(detail.funnel_status);
  return detail;
}
