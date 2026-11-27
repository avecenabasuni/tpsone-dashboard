// Property 17 dan 18 (design.md multi-tenant): Tenant audit Data_Per_Tenant
// dan `recent_changes` per Pilihan_Tenant. Setiap iterasi memakai Tenant,
// personnel, dan ID baru, dan hanya membandingkan baris milik iterasi itu.
import { env } from "cloudflare:workers";
import { and, eq, inArray } from "drizzle-orm";
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { addDays, jakartaDayStartMs } from "../../shared/dates";
import {
  activityCreateSchema,
  activityUpdateSchema,
} from "../../shared/schemas/activity";
import { productCreateSchema } from "../../shared/schemas/product";
import {
  projectCreateSchema,
  projectUpdateSchema,
} from "../../shared/schemas/project";
import { STAGE_KEYS } from "../../shared/stages";
import type { Actor, TenantRef } from "../../shared/types";
import { getDb, schema } from "../../worker/db/client";
import { AppError } from "../../worker/errors";
import {
  createActivity,
  deleteActivity,
  updateActivity,
} from "../../worker/services/activities";
import { setPersonnelProducts } from "../../worker/services/personnel";
import { createProduct, updateProduct } from "../../worker/services/products";
import {
  createProject,
  deleteProject,
  updateProject,
} from "../../worker/services/projects";
import { summarizeRecentChanges } from "../../worker/services/recent-changes";
import { addStage } from "../../worker/services/stages";
import { d1Runs } from "../helpers/fc-runs";
import { jakartaOffset } from "../helpers/project-fixtures";
import { assignProducts, insertProduct } from "../helpers/seed-data";
import { createServiceCtxForTest } from "../helpers/service-ctx";
import { addMembership, insertTenant } from "../helpers/tenant-fixtures";

// Admin seed dari migrasi 0001, supaya tidak perlu session Better Auth.
const seedAdmin: Actor = {
  personnelId: "psn_rizki_soeharto",
  userId: "usr_seed_admin",
  email: "rizki.soeharto@berca.co.id",
  fullName: "Rizki Roihan Soeharto",
  shortName: "Roihan",
  role: "staff",
  isAdmin: true,
};

/** Actor fiktif: audit-nya melanggar FK, jadi batch-nya selalu gagal. */
const ghostAdmin: Actor = {
  ...seedAdmin,
  personnelId: "psn_tidak_ada",
  userId: "usr_tidak_ada",
};

/** Entitas yang audit-nya wajib ber-Tenant data (termasuk penugasan produk). */
const TENANT_AUDIT_ENTITIES = new Set([
  "project",
  "project_stage",
  "activity",
  "product",
  "personnel",
]);

let iteration = 0;
let checkedAudits = 0;
/** Timestamp unik per operasi, supaya audit satu operasi bisa dipisahkan. */
let clock = Date.parse("2026-06-01T03:00:00Z");

async function insertPersonnel(id: string, role: "staff" | "manager") {
  await getDb(env)
    .insert(schema.personnel)
    .values({
      id,
      email: `${id}@berca.co.id`,
      fullName: `PBT ${id}`,
      shortName: id.slice(-6),
      role,
      isAdmin: false,
      active: true,
    });
}

type WriteOp =
  | { kind: "create_product"; tenant: number }
  | { kind: "update_product"; tenant: number; pick: number }
  | { kind: "create_project"; tenant: number }
  | { kind: "update_project"; tenant: number; pick: number }
  | { kind: "delete_project"; tenant: number; pick: number }
  | { kind: "add_stage"; tenant: number; pick: number; stage: number }
  | { kind: "create_activity"; tenant: number }
  | { kind: "update_activity"; tenant: number; pick: number }
  | { kind: "delete_activity"; tenant: number; pick: number }
  | { kind: "set_products"; tenant: number }
  | { kind: "fail_create_product"; tenant: number }
  | { kind: "fail_create_activity"; tenant: number };

const tenantArb = fc.nat({ max: 1 });
const pick = fc.nat();

const writeOpArb: fc.Arbitrary<WriteOp> = fc.oneof(
  fc.record({
    kind: fc.constant("create_product" as const),
    tenant: tenantArb,
  }),
  fc.record({
    kind: fc.constant("update_product" as const),
    tenant: tenantArb,
    pick,
  }),
  fc.record({
    kind: fc.constant("create_project" as const),
    tenant: tenantArb,
  }),
  fc.record({
    kind: fc.constant("update_project" as const),
    tenant: tenantArb,
    pick,
  }),
  fc.record({
    kind: fc.constant("delete_project" as const),
    tenant: tenantArb,
    pick,
  }),
  fc.record({
    kind: fc.constant("add_stage" as const),
    tenant: tenantArb,
    pick,
    stage: fc.nat({ max: STAGE_KEYS.length - 1 }),
  }),
  fc.record({
    kind: fc.constant("create_activity" as const),
    tenant: tenantArb,
  }),
  fc.record({
    kind: fc.constant("update_activity" as const),
    tenant: tenantArb,
    pick,
  }),
  fc.record({
    kind: fc.constant("delete_activity" as const),
    tenant: tenantArb,
    pick,
  }),
  fc.record({ kind: fc.constant("set_products" as const), tenant: tenantArb }),
  fc.record({
    kind: fc.constant("fail_create_product" as const),
    tenant: tenantArb,
  }),
  fc.record({
    kind: fc.constant("fail_create_activity" as const),
    tenant: tenantArb,
  }),
);

describe("audit Data_Per_Tenant", () => {
  // Feature: multi-tenant, Property 17: Audit Data_Per_Tenant mencatat Tenant data
  it("setiap audit Data_Per_Tenant baru memakai Tenant data dan gagal bersama datanya", async () => {
    const db = getDb(env);
    await fc.assert(
      fc.asyncProperty(
        fc.array(writeOpArb, { minLength: 1, maxLength: 8 }),
        async (ops) => {
          iteration += 1;
          const tag = `p17_${iteration}_${crypto.randomUUID().slice(0, 6)}`;
          const refs: TenantRef[] = [];
          const staff: string[] = [];
          const baseProducts: string[] = [];
          for (let i = 0; i < 2; i += 1) {
            const id = `tnt_${tag}_${i}`;
            await insertTenant({ id, name: `Tim ${tag} ${i}` });
            refs.push({ id, name: `Tim ${tag} ${i}` });
            const personId = `psn_${tag}_${i}`;
            await insertPersonnel(personId, "staff");
            await addMembership(personId, id);
            const product = await insertProduct({ tenantId: id });
            await assignProducts(personId, [product], id);
            staff.push(personId);
            baseProducts.push(product);
          }
          const now0 = Date.now();
          const customerId = `cus_${tag}`;
          const salesId = `sls_${tag}`;
          await db.batch([
            db.insert(schema.customers).values({
              id: customerId,
              name: `Customer ${tag}`,
              normalizedName: `customer ${tag}`,
              createdBy: seedAdmin.personnelId,
              createdAt: now0,
              updatedAt: now0,
            }),
            db.insert(schema.salesPeople).values({
              id: salesId,
              name: `Sales ${tag}`,
              normalizedName: `sales ${tag}`,
              divisionId: "div_eri",
              createdBy: seedAdmin.personnelId,
              createdAt: now0,
              updatedAt: now0,
            }),
          ]);

          const products: string[][] = [[], []];
          const projects: string[][] = [[], []];
          const activities: string[][] = [[], []];
          const choose = (list: string[], index: number) =>
            list.length === 0 ? undefined : list[index % list.length];

          for (const [index, op] of ops.entries()) {
            clock += 1000;
            const tenantId = (refs[op.tenant] as TenantRef).id;
            const scope = {
              access: refs,
              selected: [tenantId],
              memberships: [],
            };
            const ctx = createServiceCtxForTest(seedAdmin, {
              now: clock,
              tenants: scope,
            });
            const ghost = createServiceCtxForTest(ghostAdmin, {
              now: clock,
              tenants: scope,
            });
            const owner = staff[op.tenant] as string;
            const productName = `Produk ${tag} ${index}`;
            let expectWrite = true;

            try {
              switch (op.kind) {
                case "create_product": {
                  const view = await createProduct(
                    ctx,
                    productCreateSchema.parse({ name: productName }),
                  );
                  products[op.tenant]?.push(view.id);
                  break;
                }
                case "update_product": {
                  const id = choose(products[op.tenant] ?? [], op.pick);
                  if (!id) continue;
                  await updateProduct(ctx, id, {
                    color: `#${String(index).padStart(6, "0")}`,
                  });
                  break;
                }
                case "create_project": {
                  const view = await createProject(
                    ctx,
                    projectCreateSchema.parse({
                      customer_id: customerId,
                      sales_person_id: salesId,
                      owner_id: owner,
                      product_ids: [baseProducts[op.tenant]],
                    }),
                  );
                  projects[op.tenant]?.push(view.id);
                  break;
                }
                case "update_project": {
                  const id = choose(projects[op.tenant] ?? [], op.pick);
                  if (!id) continue;
                  await updateProject(
                    ctx,
                    id,
                    projectUpdateSchema.parse({ notes: `Catatan ${index}` }),
                  );
                  break;
                }
                case "delete_project": {
                  const list = projects[op.tenant] ?? [];
                  const id = choose(list, op.pick);
                  if (!id) continue;
                  await deleteProject(ctx, id);
                  list.splice(list.indexOf(id), 1);
                  break;
                }
                case "add_stage": {
                  const id = choose(projects[op.tenant] ?? [], op.pick);
                  if (!id) continue;
                  await addStage(ctx, id, {
                    stage: STAGE_KEYS[op.stage] as (typeof STAGE_KEYS)[number],
                    date: jakartaOffset(-1),
                  });
                  break;
                }
                case "create_activity": {
                  const view = await createActivity(
                    ctx,
                    activityCreateSchema.parse({
                      personnel_id: owner,
                      type_id: "meeting",
                      date: jakartaOffset(-1),
                      summary: `Aktivitas ${tag} ${index}`,
                      evidence_links: ["https://example.com/bukti"],
                    }),
                  );
                  activities[op.tenant]?.push(view.id);
                  break;
                }
                case "update_activity": {
                  const id = choose(activities[op.tenant] ?? [], op.pick);
                  if (!id) continue;
                  await updateActivity(
                    ctx,
                    id,
                    activityUpdateSchema.parse({ summary: `Ubah ${index}` }),
                  );
                  break;
                }
                case "delete_activity": {
                  const list = activities[op.tenant] ?? [];
                  const id = choose(list, op.pick);
                  if (!id) continue;
                  await deleteActivity(ctx, id);
                  list.splice(list.indexOf(id), 1);
                  break;
                }
                case "set_products": {
                  const extra = choose(products[op.tenant] ?? [], index);
                  const ids = [baseProducts[op.tenant] as string];
                  if (extra) ids.push(extra);
                  await setPersonnelProducts(ctx, owner, {
                    product_ids: ids,
                  });
                  break;
                }
                case "fail_create_product": {
                  expectWrite = false;
                  await expect(
                    createProduct(
                      ghost,
                      productCreateSchema.parse({ name: productName }),
                    ),
                  ).rejects.toThrow();
                  const rows = await db
                    .select({ id: schema.products.id })
                    .from(schema.products)
                    .where(eq(schema.products.name, productName));
                  expect(rows).toHaveLength(0);
                  break;
                }
                case "fail_create_activity": {
                  expectWrite = false;
                  const summary = `Gagal ${tag} ${index}`;
                  await expect(
                    createActivity(
                      ghost,
                      activityCreateSchema.parse({
                        personnel_id: owner,
                        type_id: "meeting",
                        date: jakartaOffset(-1),
                        summary,
                        evidence_links: ["https://example.com/gagal"],
                      }),
                    ),
                  ).rejects.toThrow();
                  const rows = await db
                    .select({ id: schema.activities.id })
                    .from(schema.activities)
                    .where(eq(schema.activities.summary, summary));
                  expect(rows).toHaveLength(0);
                  break;
                }
              }
            } catch (error) {
              // Aturan bisnis (stage ganda, penutup) boleh menolak operasi.
              if (!(error instanceof AppError)) throw error;
              expectWrite = false;
            }

            const audits = await db
              .select()
              .from(schema.auditLog)
              .where(
                and(
                  eq(schema.auditLog.at, clock),
                  inArray(schema.auditLog.actorPersonnelId, [
                    seedAdmin.personnelId,
                    ghostAdmin.personnelId,
                  ]),
                ),
              );
            if (!expectWrite) {
              expect(audits).toHaveLength(0);
              continue;
            }
            for (const row of audits) {
              if (TENANT_AUDIT_ENTITIES.has(row.entity)) {
                checkedAudits += 1;
                expect(row.tenantId, `${op.kind} ${row.entity}`).toBe(tenantId);
              }
            }
          }
        },
      ),
      { numRuns: d1Runs() },
    );
    // Penjaga: properti benar-benar memeriksa audit, bukan lulus kosong.
    expect(checkedAudits).toBeGreaterThan(0);
  }, 900_000);
});

type AuditSeed = {
  actor: number;
  entity:
    | "project"
    | "project_stage"
    | "activity"
    | "certification"
    | "product";
  tenant: number | null;
  action: "create" | "update" | "delete";
  source: "manual" | "ai";
  minute: number;
};

const RECENT_ENTITIES = new Set([
  "project",
  "project_stage",
  "activity",
  "certification",
]);
const TENANT_ENTITIES = new Set(["project", "project_stage", "activity"]);

const recentScenarioArb = fc.record({
  // Keanggotaan per actor: [aktif di T0, T1, T2] (null = tidak ada).
  members: fc.array(
    fc.tuple(
      fc.option(fc.boolean()),
      fc.option(fc.boolean()),
      fc.option(fc.boolean()),
    ),
    { minLength: 1, maxLength: 4 },
  ),
  audits: fc.array(
    fc.record({
      actor: fc.nat(),
      entity: fc.constantFrom(
        "project" as const,
        "project_stage" as const,
        "activity" as const,
        "certification" as const,
        "product" as const,
      ),
      tenant: fc.option(fc.nat({ max: 2 })),
      action: fc.constantFrom(
        "create" as const,
        "update" as const,
        "delete" as const,
      ),
      source: fc.constantFrom("manual" as const, "ai" as const),
      minute: fc.nat({ max: 600 }),
    }),
    { maxLength: 15 },
  ),
  selected: fc.subarray([0, 1, 2], { minLength: 1 }),
});

let recentIteration = 0;

describe("recent_changes per Pilihan_Tenant", () => {
  // Feature: multi-tenant, Property 18: recent_changes hanya menghitung Tenant terpilih
  it("summarizeRecentChanges sama dengan model", async () => {
    const db = getDb(env);
    await fc.assert(
      fc.asyncProperty(
        recentScenarioArb,
        async ({ members, audits, selected }) => {
          recentIteration += 1;
          const tag = `p18_${recentIteration}_${crypto.randomUUID().slice(0, 6)}`;
          // Tanggal unik per iterasi, supaya audit iterasi lain tidak ikut.
          const day = addDays("2024-01-01", recentIteration);
          const dayStart = jakartaDayStartMs(day);

          const tenantIds: string[] = [];
          for (let i = 0; i < 3; i += 1) {
            const id = `tnt_${tag}_${i}`;
            await insertTenant({ id, name: `Tim ${tag} ${i}` });
            tenantIds.push(id);
          }
          const actorIds: string[] = [];
          for (const [index, flags] of members.entries()) {
            const id = `psn_${tag}_${index}`;
            await insertPersonnel(id, "manager");
            actorIds.push(id);
            const rows = flags.flatMap((flag, t) =>
              flag === null
                ? []
                : [
                    {
                      tenantId: tenantIds[t] as string,
                      personnelId: id,
                      isTenantAdmin: false,
                      active: flag,
                      createdAt: dayStart,
                      updatedAt: dayStart,
                    },
                  ],
            );
            if (rows.length > 0) {
              await db.insert(schema.tenantMembers).values(rows);
            }
          }

          const seeds: (AuditSeed & { actorId: string; at: number })[] =
            audits.map((seed) => ({
              ...seed,
              actorId: actorIds[seed.actor % actorIds.length] as string,
              at: dayStart + seed.minute * 60_000,
            }));
          for (const [index, seed] of seeds.entries()) {
            await db.insert(schema.auditLog).values({
              id: `aud_${tag}_${index}`,
              actorPersonnelId: seed.actorId,
              source: seed.source,
              entity: seed.entity,
              entityId: `ent_${tag}_${index}`,
              action: seed.action,
              changesJson: "{}",
              at: seed.at,
              tenantId:
                seed.tenant === null
                  ? null
                  : (tenantIds[seed.tenant] as string),
            });
          }

          const selectedIds = selected.map((i) => tenantIds[i] as string);
          const activeIn = (actorIndex: number) =>
            (members[actorIndex] ?? []).some(
              (flag, t) =>
                flag === true && selectedIds.includes(tenantIds[t] as string),
            );

          // Model referensi.
          const model = new Map<
            string,
            {
              actorId: string;
              entity: string;
              action: string;
              source: string;
              count: number;
              lastAt: number;
            }
          >();
          for (const seed of seeds) {
            if (!RECENT_ENTITIES.has(seed.entity)) continue;
            const counted = TENANT_ENTITIES.has(seed.entity)
              ? seed.tenant !== null &&
                selectedIds.includes(tenantIds[seed.tenant] as string)
              : activeIn(seed.actor % actorIds.length);
            if (!counted) continue;
            const key = `${seed.actorId}|${seed.entity}|${seed.action}|${seed.source}`;
            const found = model.get(key);
            if (found) {
              found.count += 1;
              found.lastAt = Math.max(found.lastAt, seed.at);
            } else {
              model.set(key, {
                actorId: seed.actorId,
                entity: seed.entity,
                action: seed.action,
                source: seed.source,
                count: 1,
                lastAt: seed.at,
              });
            }
          }

          const ctx = createServiceCtxForTest(seedAdmin, {
            tenants: { access: [], selected: selectedIds, memberships: [] },
          });
          const rows = await summarizeRecentChanges(ctx, {
            from: day,
            to: day,
          });
          const key = (r: {
            actorId: string;
            entity: string;
            action: string;
            source: string;
          }) => `${r.actorId}|${r.entity}|${r.action}|${r.source}`;
          const actual = rows
            .filter((r) => actorIds.includes(r.actorId))
            .map((r) => ({ ...r }))
            .sort((x, y) => key(x).localeCompare(key(y)));
          const expected = [...model.values()].sort((x, y) =>
            key(x).localeCompare(key(y)),
          );
          expect(actual).toEqual(expected);
        },
      ),
      { numRuns: d1Runs() },
    );
  }, 900_000);
});
