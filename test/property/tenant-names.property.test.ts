import { env } from "cloudflare:workers";
import { eq, like } from "drizzle-orm";
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import type { Actor, TenantScope } from "../../shared/types";
import { getDb, schema } from "../../worker/db/client";
import { AppError } from "../../worker/errors";
import { createProduct, updateProduct } from "../../worker/services/products";
import { createTenant, renameTenant } from "../../worker/services/tenants";
import { d1Runs } from "../helpers/fc-runs";
import { createServiceCtxForTest } from "../helpers/service-ctx";
import { insertTenant } from "../helpers/tenant-fixtures";

// Admin seed dari migrasi 0001. Dipakai sebagai actor supaya tidak perlu
// membuat session Better Auth. Admin_Global boleh mengelola produk di Tenant
// mana pun.
const seedAdmin: Actor = {
  personnelId: "psn_rizki_soeharto",
  userId: "usr_seed_admin",
  email: "rizki.soeharto@berca.co.id",
  fullName: "Rizki Roihan Soeharto",
  shortName: "Roihan",
  role: "admin",
  isAdmin: true,
};

const BASE_NAMES = ["veeam", "trellix", "fortinet"] as const;

/** Nama dasar dengan variasi huruf besar-kecil per karakter. */
const nameArb = fc
  .tuple(
    fc.constantFrom(...BASE_NAMES),
    fc.array(fc.boolean(), { minLength: 8, maxLength: 8 }),
  )
  .map(([base, mask]) =>
    [...base]
      .map((char, index) => (mask[index] ? char.toUpperCase() : char))
      .join(""),
  );

type Op =
  | { kind: "create"; tenant: 0 | 1; name: string }
  | { kind: "rename"; target: number; name: string };

const opArb: fc.Arbitrary<Op> = fc.oneof(
  fc.record({
    kind: fc.constant("create" as const),
    tenant: fc.constantFrom(0 as const, 1 as const),
    name: nameArb,
  }),
  fc.record({
    kind: fc.constant("rename" as const),
    target: fc.nat(),
    name: nameArb,
  }),
);

type Tracked = { id: string; tenantId: string; name: string };

async function expectConflict(promise: Promise<unknown>): Promise<void> {
  const error = await promise.then(
    () => null,
    (caught: unknown) => caught,
  );
  expect(error).toBeInstanceOf(AppError);
  expect((error as AppError).code).toBe("conflict");
  expect((error as AppError).status).toBe(409);
}

type TenantOp =
  | { kind: "create"; name: string }
  | { kind: "rename"; target: number; name: string };

const tenantOpArb: fc.Arbitrary<TenantOp> = fc.oneof(
  fc.record({ kind: fc.constant("create" as const), name: nameArb }),
  fc.record({
    kind: fc.constant("rename" as const),
    target: fc.nat(),
    name: nameArb,
  }),
);

describe("keunikan nama Tenant", () => {
  // Feature: multi-tenant, Property 8: Keunikan nama Tenant dan produk
  it("create dan rename ditolak 409 jika dan hanya jika lower(nama) sama dengan Tenant lain", async () => {
    const db = getDb(env);
    await fc.assert(
      fc.asyncProperty(
        fc.array(tenantOpArb, { minLength: 1, maxLength: 8 }),
        async (ops) => {
          // Awalan unik per iterasi: nama Tenant unik global, jadi iterasi
          // dan test lain tidak saling bentrok.
          const prefix = `p${crypto.randomUUID().slice(0, 8)} `;
          let now = Date.now();
          const tracked: Array<{ id: string; name: string }> = [];

          for (const op of ops) {
            now += 1;
            const ctx = createServiceCtxForTest(seedAdmin, { now });
            const name = `${prefix}${op.name}`;
            if (op.kind === "create") {
              const clash = tracked.some(
                (t) => t.name.toLowerCase() === name.toLowerCase(),
              );
              const attempt = createTenant(ctx, { name });
              if (clash) {
                await expectConflict(attempt);
              } else {
                const view = await attempt;
                expect(view.name).toBe(name);
                tracked.push({ id: view.id, name });
              }
            } else {
              const target = tracked[op.target % Math.max(tracked.length, 1)];
              if (target === undefined) continue;
              const clash = tracked.some(
                (t) =>
                  t.id !== target.id &&
                  t.name.toLowerCase() === name.toLowerCase(),
              );
              const attempt = renameTenant(ctx, target.id, { name });
              if (clash) {
                await expectConflict(attempt);
              } else {
                const view = await attempt;
                expect(view.name).toBe(name);
                target.name = name;
              }
            }

            // Hanya membandingkan baris milik iterasi ini.
            const rows = await db
              .select({ id: schema.tenants.id, name: schema.tenants.name })
              .from(schema.tenants)
              .where(like(schema.tenants.name, `${prefix}%`));
            expect(rows.map((r) => `${r.id}:${r.name}`).sort()).toEqual(
              tracked.map((t) => `${t.id}:${t.name}`).sort(),
            );
          }
        },
      ),
      { numRuns: d1Runs() },
    );
  }, 600_000);
});

describe("keunikan nama produk per Tenant", () => {
  // Feature: multi-tenant, Property 8: Keunikan nama Tenant dan produk
  it("create dan rename ditolak 409 jika dan hanya jika Tenant sama dan lower(nama) sama", async () => {
    const db = getDb(env);
    await fc.assert(
      fc.asyncProperty(
        fc.array(opArb, { minLength: 1, maxLength: 8 }),
        async (ops) => {
          // Dua Tenant baru per iterasi: ID unik, tidak bentrok antar iterasi.
          const tenantIds = [await insertTenant(), await insertTenant()];
          const tenants: TenantScope = {
            access: tenantIds.map((id) => ({ id, name: id })),
            selected: tenantIds,
            memberships: [],
          };
          let now = Date.now();
          const tracked: Tracked[] = [];

          for (const op of ops) {
            now += 1;
            const ctx = createServiceCtxForTest(seedAdmin, { now, tenants });
            if (op.kind === "create") {
              const tenantId = tenantIds[op.tenant] as string;
              const clash = tracked.some(
                (p) =>
                  p.tenantId === tenantId &&
                  p.name.toLowerCase() === op.name.toLowerCase(),
              );
              const attempt = createProduct(ctx, {
                tenant_id: tenantId,
                name: op.name,
                color: "#64748b",
              });
              if (clash) {
                await expectConflict(attempt);
              } else {
                const view = await attempt;
                expect(view.tenant.id).toBe(tenantId);
                tracked.push({ id: view.id, tenantId, name: op.name });
              }
            } else {
              const target = tracked[op.target % Math.max(tracked.length, 1)];
              if (target === undefined) continue;
              const clash = tracked.some(
                (p) =>
                  p.id !== target.id &&
                  p.tenantId === target.tenantId &&
                  p.name.toLowerCase() === op.name.toLowerCase(),
              );
              const attempt = updateProduct(ctx, target.id, { name: op.name });
              if (clash) {
                await expectConflict(attempt);
              } else {
                const view = await attempt;
                expect(view.name).toBe(op.name);
                target.name = op.name;
              }
            }

            // Hanya membandingkan baris milik iterasi ini.
            for (const tenantId of tenantIds) {
              const rows = await db
                .select({ id: schema.products.id, name: schema.products.name })
                .from(schema.products)
                .where(eq(schema.products.tenantId, tenantId));
              const expected = tracked
                .filter((p) => p.tenantId === tenantId)
                .map((p) => `${p.id}:${p.name}`)
                .sort();
              expect(rows.map((r) => `${r.id}:${r.name}`).sort()).toEqual(
                expected,
              );
            }
          }
        },
      ),
      { numRuns: d1Runs() },
    );
  }, 600_000);
});
