// Property test siklus hidup keanggotaan dan Tenant (multi-tenant task 23,
// Property 9, 10, 11, 19, 20). Operasi dijalankan lewat service dengan actor
// Admin_Global seed, tanpa session Better Auth. Setiap iterasi membuat Tenant,
// personnel, dan produk baru dengan ID unik, lalu hanya membandingkan baris
// milik iterasi itu.
import { env } from "cloudflare:workers";
import { and, eq, inArray } from "drizzle-orm";
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import type { Actor, Role, TenantRef } from "../../shared/types";
import { getDb, schema } from "../../worker/db/client";
import { AppError } from "../../worker/errors";
import type { ServiceCtx } from "../../worker/services/context";
import {
  setPersonnelProducts,
  updatePersonnel,
} from "../../worker/services/personnel";
import { updateProduct } from "../../worker/services/products";
import {
  addTenantMember,
  updateTenantMember,
} from "../../worker/services/tenant-members";
import {
  archiveTenant,
  getReactivationPreview,
  reactivateTenant,
} from "../../worker/services/tenants";
import { d1Runs } from "../helpers/fc-runs";
import { insertProduct } from "../helpers/seed-data";
import { createServiceCtxForTest } from "../helpers/service-ctx";
import { insertTenant } from "../helpers/tenant-fixtures";

// Admin seed dari migrasi 0001 (Admin_Global).
const seedAdmin: Actor = {
  personnelId: "psn_rizki_soeharto",
  userId: "usr_seed_admin",
  email: "rizki.soeharto@berca.co.id",
  fullName: "Rizki Roihan Soeharto",
  shortName: "Roihan",
  role: "admin",
  isAdmin: true,
};

const db = () => getDb(env);

// Jam naik monoton supaya `membershipStamp` mengikuti urutan operasi.
let clock = Date.now();

/** ServiceCtx Admin_Global dengan Pilihan_Tenant `selected` (Tenant aktif). */
function adminCtx(selected: TenantRef[] = []): ServiceCtx {
  clock += 10;
  return createServiceCtxForTest(seedAdmin, {
    now: clock,
    tenants: {
      access: selected,
      selected: selected.map((t) => t.id),
      memberships: [],
    },
  });
}

/** Jalankan operasi; AppError dikembalikan sebagai kode, error lain dilempar. */
async function attempt(run: () => Promise<unknown>): Promise<string | null> {
  try {
    await run();
    return null;
  } catch (error) {
    if (error instanceof AppError) return error.code;
    throw error;
  }
}

async function insertPerson(role: Role): Promise<string> {
  const id = `psn_lc_${crypto.randomUUID()}`;
  await db()
    .insert(schema.personnel)
    .values({
      id,
      email: `${id}@berca.co.id`,
      fullName: `Personnel ${id.slice(-6)}`,
      shortName: id.slice(-6),
      role,
      isAdmin: false,
      active: true,
    });
  return id;
}

type World = {
  tenants: { id: string; name: string; products: string[] }[];
  people: string[];
};

async function buildWorld(
  tenantCount: number,
  roles: Role[],
  productsPerTenant = 2,
): Promise<World> {
  const tenants: World["tenants"] = [];
  for (let i = 0; i < tenantCount; i += 1) {
    const name = `Tim LC ${crypto.randomUUID().slice(0, 8)}`;
    const id = await insertTenant({ name });
    const products: string[] = [];
    for (let j = 0; j < productsPerTenant; j += 1) {
      products.push(await insertProduct({ tenantId: id }));
    }
    tenants.push({ id, name, products });
  }
  const people: string[] = [];
  for (const role of roles) people.push(await insertPerson(role));
  return { tenants, people };
}

async function tenantStatus(tenantId: string): Promise<"active" | "archived"> {
  const [row] = await db()
    .select({ status: schema.tenants.status })
    .from(schema.tenants)
    .where(eq(schema.tenants.id, tenantId));
  return row?.status ?? "archived";
}

async function memberRows(world: World) {
  return db()
    .select()
    .from(schema.tenantMembers)
    .where(inArray(schema.tenantMembers.personnelId, world.people));
}

async function personRow(personnelId: string) {
  const [row] = await db()
    .select()
    .from(schema.personnel)
    .where(eq(schema.personnel.id, personnelId));
  return row;
}

/** Keanggotaan aktif di Tenant berstatus aktif, per personnel. */
async function activeInActiveTenants(personnelId: string): Promise<string[]> {
  const rows = await db()
    .select({ tenantId: schema.tenantMembers.tenantId })
    .from(schema.tenantMembers)
    .innerJoin(
      schema.tenants,
      eq(schema.tenants.id, schema.tenantMembers.tenantId),
    )
    .where(
      and(
        eq(schema.tenantMembers.personnelId, personnelId),
        eq(schema.tenantMembers.active, true),
        eq(schema.tenants.status, "active"),
      ),
    );
  return rows.map((r) => r.tenantId);
}

/** Tenant_Akses personnel non-admin: Tenant aktif tempat ia Anggota aktif. */
async function accessOf(personnelId: string): Promise<string[]> {
  return (await activeInActiveTenants(personnelId)).sort();
}

const pick = <T>(items: readonly T[], n: number): T =>
  items[n % items.length] as T;

// ---------------------------------------------------------------------------
// Operasi acak keanggotaan

type Op =
  | { kind: "add"; p: number; t: number; withProduct: boolean; admin: boolean }
  | { kind: "deactivate"; p: number; t: number }
  | { kind: "activate"; p: number; t: number; withProduct: boolean }
  | { kind: "role"; p: number; role: Role }
  | { kind: "archive"; t: number }
  | { kind: "reactivateTenant"; t: number }
  | { kind: "setProducts"; p: number; t: number; mask: [boolean, boolean] }
  | { kind: "deactivateProduct"; t: number; i: number }
  | { kind: "resign"; p: number };

const nat = fc.nat({ max: 20 });
const roleArb = fc.constantFrom<Role>("staff", "manager");

const membershipOps: fc.Arbitrary<Op>[] = [
  fc.record({
    kind: fc.constant("add" as const),
    p: nat,
    t: nat,
    withProduct: fc.boolean(),
    admin: fc.boolean(),
  }),
  fc.record({ kind: fc.constant("deactivate" as const), p: nat, t: nat }),
  fc.record({
    kind: fc.constant("activate" as const),
    p: nat,
    t: nat,
    withProduct: fc.boolean(),
  }),
  fc.record({ kind: fc.constant("archive" as const), t: nat }),
  fc.record({ kind: fc.constant("reactivateTenant" as const), t: nat }),
];

/** Property 9: keanggotaan, ubah role, arsip, dan aktifkan kembali Tenant. */
const p9OpArb: fc.Arbitrary<Op> = fc.oneof(
  ...membershipOps,
  fc.record({ kind: fc.constant("role" as const), p: nat, role: roleArb }),
);

/**
 * Property 10: keanggotaan, penugasan produk, penonaktifan produk, resign, dan
 * aktifkan kembali Tenant (daftar operasi di design.md).
 */
const p10OpArb: fc.Arbitrary<Op> = fc.oneof(
  ...membershipOps,
  fc.record({
    kind: fc.constant("setProducts" as const),
    p: nat,
    t: nat,
    mask: fc.tuple(fc.boolean(), fc.boolean()),
  }),
  fc.record({
    kind: fc.constant("deactivateProduct" as const),
    t: nat,
    i: nat,
  }),
  fc.record({ kind: fc.constant("resign" as const), p: nat }),
);

async function runOp(world: World, op: Op): Promise<string | null> {
  const ctx = adminCtx();
  switch (op.kind) {
    case "add": {
      const t = pick(world.tenants, op.t);
      return attempt(() =>
        addTenantMember(ctx, t.id, {
          personnel_id: pick(world.people, op.p),
          product_ids: op.withProduct ? [pick(t.products, op.p)] : [],
          is_tenant_admin: op.admin,
        }),
      );
    }
    case "deactivate":
      return attempt(() =>
        updateTenantMember(
          ctx,
          pick(world.tenants, op.t).id,
          pick(world.people, op.p),
          { active: false },
        ),
      );
    case "activate": {
      const t = pick(world.tenants, op.t);
      return attempt(() =>
        updateTenantMember(ctx, t.id, pick(world.people, op.p), {
          active: true,
          product_ids: op.withProduct ? [pick(t.products, op.p)] : undefined,
        }),
      );
    }
    case "role":
      return attempt(() =>
        updatePersonnel(ctx, pick(world.people, op.p), { role: op.role }),
      );
    case "archive":
      return attempt(() => archiveTenant(ctx, pick(world.tenants, op.t).id));
    case "reactivateTenant":
      // Tidak pernah ditolak (Req 16.7): error apa pun membuat test gagal.
      await reactivateTenant(ctx, pick(world.tenants, op.t).id);
      return null;
    case "setProducts": {
      const t = pick(world.tenants, op.t);
      if ((await tenantStatus(t.id)) !== "active") return "skipped";
      const ids = t.products.filter((_, i) => op.mask[i]);
      return attempt(() =>
        setPersonnelProducts(adminCtx([t]), pick(world.people, op.p), {
          tenant_id: t.id,
          product_ids: ids,
        }),
      );
    }
    case "deactivateProduct": {
      const t = pick(world.tenants, op.t);
      if ((await tenantStatus(t.id)) !== "active") return "skipped";
      return attempt(() =>
        updateProduct(adminCtx([t]), pick(t.products, op.i), { active: false }),
      );
    }
    case "resign":
      return attempt(() =>
        updatePersonnel(ctx, pick(world.people, op.p), { active: false }),
      );
  }
}

const opsArb = (arb: fc.Arbitrary<Op>) =>
  fc.array(arb, { minLength: 1, maxLength: 10 });

describe("siklus hidup keanggotaan", () => {
  // Feature: multi-tenant, Property 9: Staff aktif di paling banyak satu Tenant aktif
  it("tidak ada staff dengan lebih dari satu keanggotaan aktif di Tenant aktif; pelanggaran ditolak 409", async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.array(roleArb, { minLength: 1, maxLength: 4 }),
        opsArb(p9OpArb),
        async (roles, ops) => {
          const world = await buildWorld(3, roles);
          for (const op of ops) {
            // Kondisi pelanggaran dihitung dari DB sebelum operasi.
            let mustConflict = false;
            if (op.kind === "add" || op.kind === "activate") {
              const p = pick(world.people, op.p);
              const t = pick(world.tenants, op.t).id;
              const person = await personRow(p);
              const activeIn = await activeInActiveTenants(p);
              const existing = (await memberRows(world)).find(
                (m) => m.tenantId === t && m.personnelId === p,
              );
              // `activate` hanya berlaku untuk keanggotaan nonaktif yang ada.
              const target =
                op.kind === "add"
                  ? existing?.active !== true
                  : existing !== undefined && !existing.active;
              mustConflict =
                target &&
                person?.active === true &&
                person.role === "staff" &&
                (await tenantStatus(t)) === "active" &&
                !activeIn.includes(t) &&
                activeIn.length > 0 &&
                // Tanpa produk, staff ditolak 400 lebih dulu (design langkah 1).
                op.withProduct;
            }
            if (op.kind === "role" && op.role === "staff") {
              const p = pick(world.people, op.p);
              const person = await personRow(p);
              mustConflict =
                person?.role === "manager" &&
                (await activeInActiveTenants(p)).length > 1;
            }

            const result = await runOp(world, op);
            if (mustConflict)
              expect(result, JSON.stringify(op)).toBe("conflict");

            for (const p of world.people) {
              const person = await personRow(p);
              if (person?.role !== "staff") continue;
              expect(
                (await activeInActiveTenants(p)).length,
                JSON.stringify(op),
              ).toBeLessThanOrEqual(1);
            }
          }
        },
      ),
      { numRuns: d1Runs() },
    );
  }, 900_000);

  // Feature: multi-tenant, Property 10: Invariant penugasan dan peran saat keanggotaan berubah
  it("staff aktif memegang produk aktif Tenant-nya, keanggotaan nonaktif tanpa peran dan produk, dan setiap perubahan keanggotaan diaudit", async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.array(roleArb, { minLength: 1, maxLength: 4 }),
        opsArb(p10OpArb),
        async (roles, ops) => {
          const world = await buildWorld(2, roles);
          const auditCount = async (tenantId: string, personnelId: string) =>
            (
              await db()
                .select({ id: schema.auditLog.id })
                .from(schema.auditLog)
                .where(
                  and(
                    eq(schema.auditLog.entity, "tenant_member"),
                    eq(schema.auditLog.entityId, personnelId),
                    eq(schema.auditLog.tenantId, tenantId),
                  ),
                )
            ).length;

          for (const op of ops) {
            const before = new Map(
              (await memberRows(world)).map((m) => [
                `${m.tenantId}|${m.personnelId}`,
                m,
              ]),
            );
            const auditsBefore = new Map<string, number>();
            for (const t of world.tenants) {
              for (const p of world.people) {
                auditsBefore.set(`${t.id}|${p}`, await auditCount(t.id, p));
              }
            }

            await runOp(world, op);
            const label = JSON.stringify(op);
            const members = await memberRows(world);

            for (const m of members) {
              const key = `${m.tenantId}|${m.personnelId}`;
              const person = await personRow(m.personnelId);
              const products = await db()
                .select({ active: schema.products.active })
                .from(schema.personnelProducts)
                .innerJoin(
                  schema.products,
                  eq(schema.products.id, schema.personnelProducts.productId),
                )
                .where(
                  and(
                    eq(schema.personnelProducts.personnelId, m.personnelId),
                    eq(schema.personnelProducts.tenantId, m.tenantId),
                  ),
                );
              if (!m.active) {
                expect(m.isTenantAdmin, label).toBe(false);
                expect(products, label).toEqual([]);
              } else if (
                person?.role === "staff" &&
                person.active &&
                (await tenantStatus(m.tenantId)) === "active"
              ) {
                expect(
                  products.filter((p) => p.active).length,
                  label,
                ).toBeGreaterThanOrEqual(1);
              }
              const prev = before.get(key);
              if (
                !prev ||
                prev.active !== m.active ||
                prev.isTenantAdmin !== m.isTenantAdmin
              ) {
                expect(
                  await auditCount(m.tenantId, m.personnelId),
                  label,
                ).toBeGreaterThan(auditsBefore.get(key) ?? 0);
              }
            }
          }
        },
      ),
      { numRuns: d1Runs() },
    );
  }, 900_000);
});

// ---------------------------------------------------------------------------
// Data bisnis

async function insertProjects(
  tenantId: string,
  ownerId: string,
  productId: string,
  open: number,
  closed: number,
): Promise<void> {
  const d = db();
  const suffix = crypto.randomUUID().slice(0, 8);
  const customerId = `cus_lc_${suffix}`;
  const now = Date.now();
  await d.insert(schema.customers).values({
    id: customerId,
    name: `Customer LC ${suffix}`,
    normalizedName: `customer lc ${suffix}`,
    createdBy: ownerId,
    createdAt: now,
    updatedAt: now,
  });
  for (let i = 0; i < open + closed; i += 1) {
    const projectId = `prj_lc_${suffix}_${i}`;
    const isClosed = i >= open;
    await d.batch([
      d.insert(schema.projects).values({
        id: projectId,
        customerId,
        ownerId,
        currentStage: isClosed ? "close_won" : "presentation",
        isClosed,
        createdBy: ownerId,
        createdAt: now,
        updatedAt: now,
        tenantId,
      }),
      d
        .insert(schema.projectProducts)
        .values({ projectId, productId, tenantId }),
      d.insert(schema.projectStages).values({
        id: `stg_lc_${suffix}_${i}`,
        projectId,
        stage: "presentation",
        date: "2026-05-04",
        createdBy: ownerId,
        createdAt: now,
        tenantId,
      }),
      d.insert(schema.activities).values({
        id: `act_lc_${suffix}_${i}`,
        personnelId: ownerId,
        typeId: "meeting",
        date: "2026-05-05",
        summary: `Aktivitas ${suffix} ${i}`,
        source: "manual",
        createdBy: ownerId,
        createdAt: now,
        updatedAt: now,
        tenantId,
      }),
      d.insert(schema.evidence).values({
        id: `evd_lc_${suffix}_${i}`,
        activityId: `act_lc_${suffix}_${i}`,
        kind: "link",
        url: `https://example.com/${suffix}/${i}`,
        createdBy: ownerId,
        createdAt: now,
        tenantId,
      }),
    ]);
  }
}

async function businessRows(tenantIds: string[]) {
  const d = db();
  const [projectRows, stageRows, activityRows, evidenceRows] = await d.batch([
    d
      .select()
      .from(schema.projects)
      .where(inArray(schema.projects.tenantId, tenantIds)),
    d
      .select()
      .from(schema.projectStages)
      .where(inArray(schema.projectStages.tenantId, tenantIds)),
    d
      .select()
      .from(schema.activities)
      .where(inArray(schema.activities.tenantId, tenantIds)),
    d
      .select()
      .from(schema.evidence)
      .where(inArray(schema.evidence.tenantId, tenantIds)),
  ]);
  return { projectRows, stageRows, activityRows, evidenceRows };
}

async function addMember(
  tenant: World["tenants"][number],
  personnelId: string,
  options: { products?: string[]; admin?: boolean } = {},
): Promise<void> {
  await addTenantMember(adminCtx(), tenant.id, {
    personnel_id: personnelId,
    product_ids: options.products ?? [],
    is_tenant_admin: options.admin ?? false,
  });
}

describe("keanggotaan dan data bisnis", () => {
  // Feature: multi-tenant, Property 11: Operasi keanggotaan tidak mengubah data bisnis
  it("nonaktifkan ditolak 409 berisi jumlah project open; operasi yang berhasil tidak mengubah data bisnis", async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.nat({ max: 3 }),
        fc.nat({ max: 2 }),
        fc.constantFrom("deactivate", "move", "resign", "reactivateAuto"),
        async (open, closed, kind) => {
          const world = await buildWorld(2, ["staff"]);
          const [t, u] = world.tenants as [
            World["tenants"][number],
            World["tenants"][number],
          ];
          const staff = world.people[0] as string;
          await addMember(t, staff, { products: [t.products[0] as string] });
          await insertProjects(
            t.id,
            staff,
            t.products[0] as string,
            open,
            closed,
          );
          const ids = [t.id, u.id];
          const before = await businessRows(ids);

          if (kind === "deactivate" || kind === "move") {
            const error = await updateTenantMember(adminCtx(), t.id, staff, {
              active: false,
            }).then(
              () => null,
              (caught: unknown) => caught,
            );
            if (open > 0) {
              expect(error).toBeInstanceOf(AppError);
              expect((error as AppError).status).toBe(409);
              expect((error as AppError).message).toContain(
                `${open} project open`,
              );
            } else {
              expect(error).toBe(null);
              if (kind === "move") {
                await addMember(u, staff, {
                  products: [u.products[0] as string],
                });
              }
            }
          } else if (kind === "resign") {
            await updatePersonnel(adminCtx(), staff, { active: false });
          } else {
            await archiveTenant(adminCtx(), t.id);
            await addMember(u, staff, { products: [u.products[0] as string] });
            await reactivateTenant(adminCtx(), t.id);
          }

          expect(await businessRows(ids)).toEqual(before);
        },
      ),
      { numRuns: d1Runs() },
    );
  }, 900_000);
});

// ---------------------------------------------------------------------------
// Arsip dan aktifkan kembali

const memberSpecArb = fc.record({
  role: roleArb,
  admin: fc.boolean(),
  productMask: fc.tuple(fc.boolean(), fc.boolean(), fc.boolean()),
  open: fc.nat({ max: 2 }),
});

async function seedTenantMembers(
  tenant: World["tenants"][number],
  specs: {
    role: Role;
    admin: boolean;
    productMask: [boolean, boolean, boolean];
    open: number;
  }[],
): Promise<string[]> {
  const people: string[] = [];
  for (const spec of specs) {
    const p = await insertPerson(spec.role);
    let held = tenant.products.filter((_, i) => spec.productMask[i]);
    if (spec.role === "staff" && held.length === 0) {
      held = [tenant.products[0] as string];
    }
    await addMember(tenant, p, { products: held, admin: spec.admin });
    if (spec.role === "staff" && spec.open > 0) {
      await insertProjects(tenant.id, p, held[0] as string, spec.open, 1);
    }
    people.push(p);
  }
  return people;
}

async function tenantSnapshot(tenantId: string) {
  const d = db();
  const [members, assignments] = await d.batch([
    d
      .select()
      .from(schema.tenantMembers)
      .where(eq(schema.tenantMembers.tenantId, tenantId)),
    d
      .select()
      .from(schema.personnelProducts)
      .where(eq(schema.personnelProducts.tenantId, tenantId)),
  ]);
  const sortBy = <T>(rows: T[], key: (row: T) => string) =>
    [...rows].sort((x, y) => key(x).localeCompare(key(y)));
  return {
    members: sortBy(members, (m) => m.personnelId),
    assignments: sortBy(assignments, (a) => `${a.personnelId}|${a.productId}`),
    business: await businessRows([tenantId]),
  };
}

describe("arsip dan aktifkan kembali Tenant", () => {
  // Feature: multi-tenant, Property 19: Arsip lalu aktifkan kembali memulihkan akses
  it("arsip lalu aktifkan kembali mengembalikan keanggotaan, peran, penugasan, data, dan akses", async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.array(memberSpecArb, { minLength: 1, maxLength: 4 }),
        async (specs) => {
          const world = await buildWorld(1, [], 3);
          const t = world.tenants[0] as World["tenants"][number];
          const people = await seedTenantMembers(t, specs);
          const before = await tenantSnapshot(t.id);

          await archiveTenant(adminCtx(), t.id);
          for (const p of people) {
            expect(await accessOf(p)).not.toContain(t.id);
          }
          expect(await tenantSnapshot(t.id)).toEqual(before);

          await reactivateTenant(adminCtx(), t.id);
          expect(await tenantSnapshot(t.id)).toEqual(before);
          for (const p of people) {
            expect(await accessOf(p)).toContain(t.id);
          }
        },
      ),
      { numRuns: d1Runs() },
    );
  }, 900_000);

  // Feature: multi-tenant, Property 20: Pratinjau aktifkan kembali sama dengan efeknya
  it("pratinjau tidak mengubah DB dan sama dengan keanggotaan yang dinonaktifkan; aktifkan kembali selalu berhasil", async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.array(fc.record({ spec: memberSpecArb, joinOther: fc.boolean() }), {
          minLength: 1,
          maxLength: 4,
        }),
        async (entries) => {
          const world = await buildWorld(2, [], 3);
          const [t, u] = world.tenants as [
            World["tenants"][number],
            World["tenants"][number],
          ];
          const people = await seedTenantMembers(
            t,
            entries.map((e) => e.spec),
          );
          await archiveTenant(adminCtx(), t.id);
          for (const [i, entry] of entries.entries()) {
            if (!entry.joinOther) continue;
            const p = people[i] as string;
            await addMember(u, p, {
              products:
                entry.spec.role === "staff" ? [u.products[0] as string] : [],
            });
          }

          const beforeT = await tenantSnapshot(t.id);
          const beforeU = await tenantSnapshot(u.id);
          const preview = await getReactivationPreview(adminCtx(), t.id);
          expect(await tenantSnapshot(t.id)).toEqual(beforeT);
          expect(await tenantSnapshot(u.id)).toEqual(beforeU);

          // Model: staff yang juga bergabung ke U.
          const expected = entries
            .map((entry, i) => ({ entry, id: people[i] as string }))
            .filter(
              ({ entry }) => entry.spec.role === "staff" && entry.joinOther,
            )
            .map(({ entry, id }) => ({ id, open: entry.spec.open }))
            .sort((x, y) => x.id.localeCompare(y.id));
          const previewed = preview.deactivations
            .map((d) => ({ id: d.personnel.id, open: d.open_projects }))
            .sort((x, y) => x.id.localeCompare(y.id));
          expect(previewed).toEqual(expected);

          const view = await reactivateTenant(adminCtx(), t.id);
          expect(view.status).toBe("active");
          const after = await tenantSnapshot(t.id);
          const deactivated = after.members
            .filter((m) => {
              const prev = beforeT.members.find(
                (b) => b.personnelId === m.personnelId,
              );
              return prev?.active === true && !m.active;
            })
            .map((m) => m.personnelId)
            .sort();
          expect(deactivated).toEqual(previewed.map((d) => d.id));
        },
      ),
      { numRuns: d1Runs() },
    );
  }, 900_000);
});
