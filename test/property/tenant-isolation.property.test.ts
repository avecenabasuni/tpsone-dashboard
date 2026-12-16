// Property 4 sampai 7 (design.md multi-tenant): isolasi baca, akses by-id di
// luar pilihan, konsistensi Tenant pada data dan relasinya, serta tautan dan
// pemilik dari Tenant yang sama. Setiap iterasi membangun dataset baru di 2
// sampai 3 Tenant (ID unik per iterasi) lewat service, lalu hanya
// membandingkan baris milik iterasi itu.
import { env } from "cloudflare:workers";
import { eq, inArray } from "drizzle-orm";
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
  activityCreateSchema,
  activityListQuerySchema,
  activityUpdateSchema,
} from "../../shared/schemas/activity";
import { certificationCreateSchema } from "../../shared/schemas/certification";
import {
  projectCreateSchema,
  projectListQuerySchema,
  projectUpdateSchema,
} from "../../shared/schemas/project";
import { STAGE_KEYS, type StageKey } from "../../shared/stages";
import type { Actor, TenantRef, TenantScope } from "../../shared/types";
import { getDb, schema } from "../../worker/db/client";
import { AppError } from "../../worker/errors";
import {
  createActivity,
  deleteActivity,
  listActivities,
  updateActivity,
} from "../../worker/services/activities";
import {
  createCertification,
  deleteCertification,
  listCertifications,
  updateCertification,
} from "../../worker/services/certifications";
import type { ServiceCtx } from "../../worker/services/context";
import {
  listPersonnel,
  setPersonnelProducts,
} from "../../worker/services/personnel";
import {
  deleteProduct,
  listProducts,
  updateProduct,
} from "../../worker/services/products";
import {
  createProject,
  deleteProject,
  getProject,
  listProjects,
  updateProject,
} from "../../worker/services/projects";
import { addStage, deleteStage } from "../../worker/services/stages";
import { loadTeam } from "../../worker/services/team";
import { d1Runs } from "../helpers/fc-runs";
import { jakartaOffset } from "../helpers/project-fixtures";
import { assignProducts, insertProduct } from "../helpers/seed-data";
import { createServiceCtxForTest } from "../helpers/service-ctx";
import {
  addMembership,
  deactivateMembership,
  insertTenant,
} from "../helpers/tenant-fixtures";

// Admin seed dari migrasi 0001, supaya tidak perlu session Better Auth.
const seedAdmin: Actor = {
  personnelId: "psn_rizki_soeharto",
  userId: "usr_seed_admin",
  email: "rizki.soeharto@berca.co.id",
  fullName: "Rizki Roihan Soeharto",
  shortName: "Roihan",
  role: "admin",
  isAdmin: true,
};

const LIST_ALL = projectListQuerySchema.parse({ page_size: 100 });

type TenantSpec = {
  staff: number;
  products: number;
  projects: { owner: number; stages: number[] }[];
  activities: { person: number; evidence: boolean }[];
};

const tenantSpecArb: fc.Arbitrary<TenantSpec> = fc.record({
  staff: fc.integer({ min: 1, max: 2 }),
  products: fc.integer({ min: 1, max: 2 }),
  projects: fc.array(
    fc.record({
      owner: fc.nat(),
      stages: fc.subarray([0, 1, 2], { maxLength: 2 }),
    }),
    { maxLength: 3 },
  ),
  activities: fc.array(
    fc.record({ person: fc.nat(), evidence: fc.boolean() }),
    { maxLength: 2 },
  ),
});

const worldArb = fc.array(tenantSpecArb, { minLength: 2, maxLength: 3 });

type TenantWorld = {
  ref: TenantRef;
  staff: string[];
  products: string[];
  projects: string[];
  stages: string[];
  activities: string[];
  certifications: string[];
};

type World = {
  tag: string;
  tenants: TenantWorld[];
  refs: TenantRef[];
  customerId: string;
  salesId: string;
};

let iteration = 0;

function scopeOf(refs: TenantRef[], selected: string[]): TenantScope {
  return { access: refs, selected, memberships: [] };
}

function ctxFor(world: World, selected: string[]): ServiceCtx {
  return createServiceCtxForTest(seedAdmin, {
    tenants: scopeOf(world.refs, selected),
  });
}

async function insertPersonnel(id: string) {
  await getDb(env)
    .insert(schema.personnel)
    .values({
      id,
      email: `${id}@berca.co.id`,
      fullName: `PBT ${id}`,
      shortName: id.slice(-6),
      role: "staff",
      isAdmin: false,
      active: true,
    });
}

/** Bangun dataset lewat service: produk, staff, project, stage, aktivitas, sertifikasi. */
async function buildWorld(specs: TenantSpec[]): Promise<World> {
  iteration += 1;
  const tag = `p4_${iteration}_${crypto.randomUUID().slice(0, 6)}`;
  const db = getDb(env);
  const now = Date.now();
  const customerId = `cus_${tag}`;
  const salesId = `sls_${tag}`;
  await db.batch([
    db.insert(schema.customers).values({
      id: customerId,
      name: `Customer ${tag}`,
      normalizedName: `customer ${tag}`,
      createdBy: seedAdmin.personnelId,
      createdAt: now,
      updatedAt: now,
    }),
    db.insert(schema.salesPeople).values({
      id: salesId,
      name: `Sales ${tag}`,
      normalizedName: `sales ${tag}`,
      divisionId: "div_eri",
      createdBy: seedAdmin.personnelId,
      createdAt: now,
      updatedAt: now,
    }),
  ]);

  const refs: TenantRef[] = specs.map((_, i) => ({
    id: `tnt_${tag}_${i}`,
    name: `Tim ${tag} ${i}`,
  }));
  const tenants: TenantWorld[] = [];
  for (const [i, spec] of specs.entries()) {
    const ref = refs[i] as TenantRef;
    await insertTenant(ref);
    const world: TenantWorld = {
      ref,
      staff: [],
      products: [],
      projects: [],
      stages: [],
      activities: [],
      certifications: [],
    };
    for (let p = 0; p < spec.products; p += 1) {
      world.products.push(await insertProduct({ tenantId: ref.id }));
    }
    for (let s = 0; s < spec.staff; s += 1) {
      const id = `psn_${tag}_${i}_${s}`;
      await insertPersonnel(id);
      await addMembership(id, ref.id);
      await assignProducts(id, world.products, ref.id);
      world.staff.push(id);
    }
    const ctx = createServiceCtxForTest(seedAdmin, {
      tenants: scopeOf(refs, [ref.id]),
    });
    for (const project of spec.projects) {
      const owner = world.staff[project.owner % world.staff.length] as string;
      const view = await createProject(
        ctx,
        projectCreateSchema.parse({
          customer_id: customerId,
          sales_person_id: salesId,
          owner_id: owner,
          product_ids: world.products,
          stage_keys: project.stages.map((s) => STAGE_KEYS[s]),
        }),
      );
      world.projects.push(view.id);
    }
    for (const [a, activity] of spec.activities.entries()) {
      const person = world.staff[
        activity.person % world.staff.length
      ] as string;
      const view = await createActivity(
        ctx,
        activityCreateSchema.parse({
          personnel_id: person,
          type_id: "meeting",
          date: jakartaOffset(-1),
          summary: `Aktivitas ${tag} ${i} ${a}`,
          evidence_links: activity.evidence
            ? [`https://example.com/${tag}/${i}/${a}`]
            : [],
        }),
      );
      world.activities.push(view.id);
    }
    const cert = await createCertification(
      ctx,
      certificationCreateSchema.parse({
        personnel_id: world.staff[0],
        issuer: `Penerbit ${tag} ${i}`,
        product_id: world.products[0],
        name: `Sertifikasi ${tag} ${i}`,
        kind: "certification",
        status: "planned",
        date: jakartaOffset(0),
      }),
    );
    world.certifications.push(cert.id);
    if (world.projects.length > 0) {
      const stageRows = await db
        .select({ id: schema.projectStages.id })
        .from(schema.projectStages)
        .where(inArray(schema.projectStages.projectId, world.projects));
      world.stages.push(...stageRows.map((row) => row.id));
    }
    tenants.push(world);
  }
  return { tag, tenants, refs, customerId, salesId };
}

/** Semua baris Data_Per_Tenant dan sertifikasi milik satu Tenant iterasi ini. */
async function snapshotTenant(world: TenantWorld) {
  const db = getDb(env);
  const t = world.ref.id;
  const [p, pp, ps, a, e, pr, pa, c, tm] = await db.batch([
    db.select().from(schema.projects).where(eq(schema.projects.tenantId, t)),
    db
      .select()
      .from(schema.projectProducts)
      .where(eq(schema.projectProducts.tenantId, t)),
    db
      .select()
      .from(schema.projectStages)
      .where(eq(schema.projectStages.tenantId, t)),
    db
      .select()
      .from(schema.activities)
      .where(eq(schema.activities.tenantId, t)),
    db.select().from(schema.evidence).where(eq(schema.evidence.tenantId, t)),
    db.select().from(schema.products).where(eq(schema.products.tenantId, t)),
    db
      .select()
      .from(schema.personnelProducts)
      .where(eq(schema.personnelProducts.tenantId, t)),
    db
      .select()
      .from(schema.certifications)
      .where(inArray(schema.certifications.personnelId, world.staff)),
    db
      .select()
      .from(schema.tenantMembers)
      .where(eq(schema.tenantMembers.tenantId, t)),
  ]);
  const sortById = <T extends Record<string, unknown>>(rows: T[]) =>
    [...rows].sort((x, y) =>
      JSON.stringify(x).localeCompare(JSON.stringify(y)),
    );
  return [p, pp, ps, a, e, pr, pa, c, tm].map((rows) =>
    sortById(rows as Record<string, unknown>[]),
  );
}

/** Jalankan operasi yang wajib gagal dengan `code` tertentu. */
async function expectCode(code: string, run: () => Promise<unknown>) {
  try {
    await run();
  } catch (error) {
    expect(error).toBeInstanceOf(AppError);
    expect((error as AppError).code).toBe(code);
    return;
  }
  throw new Error(`operasi seharusnya gagal dengan ${code}`);
}

const sorted = (ids: string[]) => [...ids].sort();

describe("isolasi lintas service", () => {
  // Feature: multi-tenant, Property 4: Baca hanya mengembalikan Tenant terpilih
  it("baca hanya mengembalikan Tenant terpilih, dan semua baris Tenant terpilih ikut", async () => {
    await fc.assert(
      fc.asyncProperty(
        worldArb,
        fc.array(fc.boolean(), { minLength: 3, maxLength: 3 }),
        async (specs, flags) => {
          const world = await buildWorld(specs);
          let chosen = world.tenants.filter((_, i) => flags[i]);
          if (chosen.length === 0) chosen = [world.tenants[0] as TenantWorld];
          const selected = chosen.map((t) => t.ref.id);
          const ctx = ctxFor(world, selected);
          const all = (key: keyof TenantWorld) =>
            sorted(chosen.flatMap((t) => t[key] as string[]));

          const projects = await listProjects(ctx, LIST_ALL);
          expect(sorted(projects.items.map((p) => p.id))).toEqual(
            all("projects"),
          );
          for (const item of projects.items) {
            const detail = await getProject(ctx, item.id);
            for (const product of detail.products) {
              expect(all("products")).toContain(product.id);
            }
          }

          const activities = await listActivities(
            ctx,
            activityListQuerySchema.parse({}),
          );
          expect(sorted(activities.map((a) => a.id))).toEqual(
            all("activities"),
          );

          const products = await listProducts(ctx, { activeOnly: false });
          expect(sorted(products.map((p) => p.id))).toEqual(all("products"));
          for (const tenant of chosen) {
            const own = await listProducts(ctx, {
              activeOnly: false,
              tenantId: tenant.ref.id,
            });
            expect(sorted(own.map((p) => p.id))).toEqual(
              sorted(tenant.products),
            );
            const staff = await listPersonnel(ctx, {
              includeInactive: false,
              tenantId: tenant.ref.id,
              role: "staff",
            });
            expect(sorted(staff.map((p) => p.id))).toEqual(
              sorted(tenant.staff),
            );
          }

          const team = await loadTeam(ctx);
          expect(sorted(team.map((p) => p.id))).toEqual(all("staff"));
          const people = await listPersonnel(ctx, { includeInactive: false });
          expect(sorted(people.map((p) => p.id))).toEqual(all("staff"));

          const certs = await listCertifications(ctx, {});
          expect(sorted(certs.map((c) => c.id))).toEqual(all("certifications"));
        },
      ),
      { numRuns: d1Runs() },
    );
  }, 900_000);

  // Feature: multi-tenant, Property 5: Akses by-id di luar pilihan adalah 404 tanpa perubahan
  it("akses by-id ke data Tenant di luar pilihan dibalas not_found tanpa perubahan", async () => {
    await fc.assert(
      fc.asyncProperty(worldArb, fc.nat(), async (specs, pickSelected) => {
        const world = await buildWorld(specs);
        const inside = world.tenants[
          pickSelected % world.tenants.length
        ] as TenantWorld;
        const ctx = ctxFor(world, [inside.ref.id]);
        const outside = world.tenants.filter((t) => t !== inside);
        const before = await Promise.all(outside.map(snapshotTenant));

        for (const other of outside) {
          for (const id of other.projects) {
            await expectCode("not_found", () => getProject(ctx, id));
            await expectCode("not_found", () =>
              updateProject(
                ctx,
                id,
                projectUpdateSchema.parse({ notes: "dari luar" }),
              ),
            );
            await expectCode("not_found", () =>
              addStage(ctx, id, { stage: "poc", date: jakartaOffset(-1) }),
            );
            for (const stageId of other.stages) {
              await expectCode("not_found", () =>
                deleteStage(ctx, id, stageId),
              );
            }
            await expectCode("not_found", () => deleteProject(ctx, id));
          }
          for (const id of other.activities) {
            await expectCode("not_found", () =>
              updateActivity(
                ctx,
                id,
                activityUpdateSchema.parse({ summary: "dari luar" }),
              ),
            );
            await expectCode("not_found", () => deleteActivity(ctx, id));
          }
          for (const id of other.products) {
            await expectCode("not_found", () =>
              updateProduct(ctx, id, { color: "#000000" }),
            );
            await expectCode("not_found", () => deleteProduct(ctx, id));
          }
          for (const id of other.certifications) {
            await expectCode("not_found", () =>
              updateCertification(ctx, id, { name: "dari luar" }),
            );
            await expectCode("not_found", () => deleteCertification(ctx, id));
          }
          await expectCode("not_found", () =>
            setPersonnelProducts(ctx, other.staff[0] as string, {
              tenant_id: other.ref.id,
              product_ids: other.products,
            }),
          );
          await expectCode("not_found", () =>
            listProducts(ctx, { activeOnly: false, tenantId: other.ref.id }),
          );
        }

        expect(await Promise.all(outside.map(snapshotTenant))).toEqual(before);
      }),
      { numRuns: d1Runs() },
    );
  }, 900_000);

  // Feature: multi-tenant, Property 6: Konsistensi Tenant pada data dan relasinya
  it("baris Data_Per_Tenant ber-Tenant, anak mengikuti induk, dan Tenant tidak berubah", async () => {
    type UpdateOp =
      | { kind: "notes"; tenant: number; pick: number }
      | { kind: "products"; tenant: number; pick: number; keep: boolean }
      | { kind: "stage"; tenant: number; pick: number; stage: number }
      | { kind: "activity"; tenant: number; pick: number }
      | { kind: "assign"; tenant: number; pick: number };
    const opArb: fc.Arbitrary<UpdateOp> = fc.oneof(
      fc.record({
        kind: fc.constant("notes" as const),
        tenant: fc.nat(),
        pick: fc.nat(),
      }),
      fc.record({
        kind: fc.constant("products" as const),
        tenant: fc.nat(),
        pick: fc.nat(),
        keep: fc.boolean(),
      }),
      fc.record({
        kind: fc.constant("stage" as const),
        tenant: fc.nat(),
        pick: fc.nat(),
        stage: fc.nat({ max: STAGE_KEYS.length - 1 }),
      }),
      fc.record({
        kind: fc.constant("activity" as const),
        tenant: fc.nat(),
        pick: fc.nat(),
      }),
      fc.record({
        kind: fc.constant("assign" as const),
        tenant: fc.nat(),
        pick: fc.nat(),
      }),
    );
    const db = getDb(env);

    await fc.assert(
      fc.asyncProperty(
        worldArb,
        fc.array(opArb, { maxLength: 6 }),
        async (specs, ops) => {
          const world = await buildWorld(specs);
          const tenantIds = world.refs.map((r) => r.id);

          // Query join dijalankan satu per satu, bukan di db.batch(): baris
          // batch D1 berupa objek per nama kolom, sehingga kolom bernama sama
          // (`tenant_id` induk dan anak) saling menimpa.
          const read = async () => {
            const staffIds = world.tenants.flatMap((t) => t.staff);
            const p = await db
              .select()
              .from(schema.projects)
              .where(eq(schema.projects.customerId, world.customerId));
            const pp = await db
              .select()
              .from(schema.projectProducts)
              .innerJoin(
                schema.projects,
                eq(schema.projects.id, schema.projectProducts.projectId),
              )
              .where(eq(schema.projects.customerId, world.customerId));
            const ps = await db
              .select()
              .from(schema.projectStages)
              .innerJoin(
                schema.projects,
                eq(schema.projects.id, schema.projectStages.projectId),
              )
              .where(eq(schema.projects.customerId, world.customerId));
            const a = await db
              .select()
              .from(schema.activities)
              .where(inArray(schema.activities.personnelId, staffIds));
            const e = await db
              .select()
              .from(schema.evidence)
              .innerJoin(
                schema.activities,
                eq(schema.activities.id, schema.evidence.activityId),
              )
              .where(inArray(schema.activities.personnelId, staffIds));
            const pr = await db
              .select()
              .from(schema.products)
              .where(inArray(schema.products.tenantId, tenantIds));
            const pa = await db
              .select()
              .from(schema.personnelProducts)
              .innerJoin(
                schema.products,
                eq(schema.products.id, schema.personnelProducts.productId),
              )
              .where(inArray(schema.products.tenantId, tenantIds));
            return { p, pp, ps, a, e, pr, pa };
          };

          const check = async () => {
            const rows = await read();
            const tenantOf = new Map<string, string>();
            for (const row of rows.p) {
              expect(row.tenantId).not.toBeNull();
              expect(tenantIds).toContain(row.tenantId);
              tenantOf.set(row.id, row.tenantId);
            }
            for (const row of rows.pp) {
              expect(row.project_products.tenantId).toBe(row.projects.tenantId);
            }
            for (const row of rows.ps) {
              expect(row.project_stages.tenantId).toBe(row.projects.tenantId);
            }
            for (const row of rows.a) {
              expect(tenantIds).toContain(row.tenantId);
              tenantOf.set(row.id, row.tenantId);
            }
            for (const row of rows.e) {
              expect(row.evidence.tenantId).toBe(row.activities.tenantId);
            }
            for (const row of rows.pr) {
              expect(tenantIds).toContain(row.tenantId);
              tenantOf.set(row.id, row.tenantId);
            }
            for (const row of rows.pa) {
              expect(row.personnel_products.tenantId).toBe(
                row.products.tenantId,
              );
            }
            return tenantOf;
          };

          const initial = await check();
          for (const [index, op] of ops.entries()) {
            const tenant = world.tenants[
              op.tenant % world.tenants.length
            ] as TenantWorld;
            const ctx = ctxFor(world, [tenant.ref.id]);
            const project =
              tenant.projects.length > 0
                ? tenant.projects[op.pick % tenant.projects.length]
                : undefined;
            try {
              if (op.kind === "notes" && project) {
                await updateProject(
                  ctx,
                  project,
                  projectUpdateSchema.parse({ notes: `Catatan ${index}` }),
                );
              } else if (op.kind === "products" && project) {
                const ids = op.keep
                  ? tenant.products
                  : tenant.products.slice(0, 1);
                await updateProject(
                  ctx,
                  project,
                  projectUpdateSchema.parse({ product_ids: ids }),
                );
              } else if (op.kind === "stage" && project) {
                await addStage(ctx, project, {
                  stage: STAGE_KEYS[op.stage] as StageKey,
                  date: jakartaOffset(-1),
                });
              } else if (op.kind === "activity") {
                const id =
                  tenant.activities[
                    op.pick % Math.max(1, tenant.activities.length)
                  ];
                if (id) {
                  await updateActivity(
                    ctx,
                    id,
                    activityUpdateSchema.parse({ summary: `Ubah ${index}` }),
                  );
                }
              } else if (op.kind === "assign") {
                const person = tenant.staff[op.pick % tenant.staff.length];
                if (person) {
                  await setPersonnelProducts(ctx, person, {
                    product_ids: tenant.products,
                  });
                }
              }
            } catch (error) {
              // Aturan bisnis (stage ganda, penutup) boleh menolak operasi.
              if (!(error instanceof AppError)) throw error;
            }
            const after = await check();
            for (const [id, tenantId] of initial) {
              if (after.has(id)) expect(after.get(id)).toBe(tenantId);
            }
          }
        },
      ),
      { numRuns: d1Runs() },
    );
  }, 900_000);

  // Feature: multi-tenant, Property 7: Tautan dan pemilik harus dari Tenant yang sama dan aktif
  it("create diterima iff produk, pemilik, dan personnel dari Tenant data dan aktif", async () => {
    const db = getDb(env);
    await fc.assert(
      fc.asyncProperty(
        worldArb,
        fc.record({
          target: fc.nat(),
          ownerTenant: fc.nat(),
          productTenant: fc.nat(),
          ownerActive: fc.boolean(),
          certProductTenant: fc.nat(),
        }),
        async (specs, pick) => {
          const world = await buildWorld(specs);
          const n = world.tenants.length;
          const target = world.tenants[pick.target % n] as TenantWorld;
          const ownerSide = world.tenants[pick.ownerTenant % n] as TenantWorld;
          const productSide = world.tenants[
            pick.productTenant % n
          ] as TenantWorld;
          const owner = ownerSide.staff[0] as string;
          if (!pick.ownerActive) {
            await deactivateMembership(owner, ownerSide.ref.id);
          }
          const product = productSide.products[0] as string;
          const ctx = ctxFor(world, [target.ref.id]);
          const ownerOk = ownerSide === target && pick.ownerActive;
          // Penugasan dilepas saat keanggotaan nonaktif, jadi produk hanya
          // dipegang pemilik aktif di Tenant-nya sendiri.
          const productOk = productSide === target && ownerOk;

          const countProjects = async () =>
            (
              await db
                .select({ id: schema.projects.id })
                .from(schema.projects)
                .where(eq(schema.projects.customerId, world.customerId))
            ).length;
          const projectsBefore = await countProjects();
          const projectInput = projectCreateSchema.parse({
            customer_id: world.customerId,
            sales_person_id: world.salesId,
            owner_id: owner,
            product_ids: [product],
          });
          if (ownerOk && productOk) {
            const view = await createProject(ctx, projectInput);
            const [row] = await db
              .select({ tenantId: schema.projects.tenantId })
              .from(schema.projects)
              .where(eq(schema.projects.id, view.id));
            expect(row?.tenantId).toBe(target.ref.id);
          } else {
            await expectCode("validation", () =>
              createProject(ctx, projectInput),
            );
            expect(await countProjects()).toBe(projectsBefore);
          }

          const summary = `Tautan ${world.tag}`;
          const activityInput = activityCreateSchema.parse({
            personnel_id: owner,
            type_id: "meeting",
            date: jakartaOffset(-1),
            summary,
          });
          if (ownerOk) {
            await createActivity(ctx, activityInput);
          } else {
            await expectCode("validation", () =>
              createActivity(ctx, activityInput),
            );
            const rows = await db
              .select({ id: schema.activities.id })
              .from(schema.activities)
              .where(eq(schema.activities.summary, summary));
            expect(rows).toHaveLength(0);
          }

          // Sertifikasi: produk baru harus milik Tenant terpilih tempat
          // pemilik Anggota aktif. Pemilik = staff aktif Tenant target.
          const certOwner = target.staff[0] as string;
          const certOwnerActive = !(target === ownerSide && !pick.ownerActive);
          const certSide = world.tenants[
            pick.certProductTenant % n
          ] as TenantWorld;
          const certName = `Sertifikasi tautan ${world.tag}`;
          const certInput = certificationCreateSchema.parse({
            personnel_id: certOwner,
            issuer: "PearsonVue",
            product_id: certSide.products[0],
            name: certName,
            kind: "certification",
            status: "planned",
            date: jakartaOffset(0),
          });
          if (certOwnerActive && certSide === target) {
            await createCertification(ctx, certInput);
          } else {
            await expectCode("validation", () =>
              createCertification(ctx, certInput),
            );
            const rows = await db
              .select({ id: schema.certifications.id })
              .from(schema.certifications)
              .where(eq(schema.certifications.name, certName));
            expect(rows).toHaveLength(0);
          }
        },
      ),
      { numRuns: d1Runs() },
    );
  }, 900_000);
});
