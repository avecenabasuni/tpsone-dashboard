import { env } from "cloudflare:workers";
import { count, eq, inArray } from "drizzle-orm";
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { FIRST_TENANT_ID } from "../../shared/tenant";
import type { Actor } from "../../shared/types";
import { getDb, schema } from "../../worker/db/client";
import {
  createPersonnel,
  updatePersonnel,
} from "../../worker/services/personnel";
import { d1Runs } from "../helpers/fc-runs";
import { insertProduct } from "../helpers/seed-data";
import { createServiceCtxForTest } from "../helpers/service-ctx";

// Admin seed dari migrasi 0001. Dipakai sebagai actor supaya tidak perlu
// membuat session Better Auth.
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

type Op =
  | { kind: "add"; role: "staff" | "manager" }
  | { kind: "add_failing" }
  | { kind: "add_duplicate"; target: number }
  | { kind: "resign"; target: number }
  | { kind: "reactivate"; target: number };

const opArb: fc.Arbitrary<Op> = fc.oneof(
  fc.record({
    kind: fc.constant("add" as const),
    role: fc.constantFrom("staff" as const, "manager" as const),
  }),
  fc.record({ kind: fc.constant("add_failing" as const) }),
  fc.record({ kind: fc.constant("add_duplicate" as const), target: fc.nat() }),
  fc.record({ kind: fc.constant("resign" as const), target: fc.nat() }),
  fc.record({ kind: fc.constant("reactivate" as const), target: fc.nat() }),
);

let iteration = 0;

describe("keanggotaan TPS 1 di Tahap_1", () => {
  // Feature: multi-tenant, Property 22: Keanggotaan TPS 1 mengikuti status personnel di Tahap_1
  it("setiap personnel punya tepat satu keanggotaan TPS 1 sesuai statusnya", async () => {
    const db = getDb(env);
    await fc.assert(
      fc.asyncProperty(
        fc.array(opArb, { minLength: 1, maxLength: 6 }),
        async (ops) => {
          iteration += 1;
          let now = Date.parse("2026-06-01T03:00:00Z") + iteration * 1000;
          const product = await insertProduct();
          // Model: personnel milik iterasi ini dan status aktifnya.
          const model = new Map<string, boolean>();
          const emails: string[] = [];
          const ids: string[] = [];

          for (const [index, op] of ops.entries()) {
            now += 1;
            const ctx = createServiceCtxForTest(seedAdmin, { now });
            if (op.kind === "add" || op.kind === "add_failing") {
              const email = `pbt.${iteration}.${index}@berca.co.id`;
              const input = {
                email,
                full_name: `PBT ${iteration} ${index}`,
                short_name: `P${iteration}${index}`,
                role: op.kind === "add" ? op.role : ("staff" as const),
                is_admin: false,
                product_ids: [product],
              };
              if (op.kind === "add") {
                const view = await createPersonnel(ctx, input);
                model.set(view.id, true);
                emails.push(email);
                ids.push(view.id);
              } else {
                const ghost = createServiceCtxForTest(ghostAdmin, { now });
                await expect(createPersonnel(ghost, input)).rejects.toThrow();
              }
            } else if (op.kind === "add_duplicate") {
              const email = emails[op.target % Math.max(emails.length, 1)];
              if (email === undefined) continue;
              await expect(
                createPersonnel(ctx, {
                  email,
                  full_name: "Duplikat",
                  short_name: "Dup",
                  role: "staff",
                  is_admin: false,
                  product_ids: [product],
                }),
              ).rejects.toThrow();
            } else {
              const id = ids[op.target % Math.max(ids.length, 1)];
              if (id === undefined) continue;
              const active = op.kind === "reactivate";
              await updatePersonnel(ctx, id, { active });
              model.set(id, active);
            }

            // Hanya membandingkan baris milik iterasi ini.
            const people =
              ids.length === 0
                ? []
                : await db
                    .select({
                      id: schema.personnel.id,
                      active: schema.personnel.active,
                    })
                    .from(schema.personnel)
                    .where(inArray(schema.personnel.id, ids));
            expect(new Map(people.map((p) => [p.id, p.active]))).toEqual(model);
            const members =
              ids.length === 0
                ? []
                : await db
                    .select()
                    .from(schema.tenantMembers)
                    .where(inArray(schema.tenantMembers.personnelId, ids));
            expect(members).toHaveLength(ids.length);
            for (const member of members) {
              expect(member.tenantId).toBe(FIRST_TENANT_ID);
              expect(member.active).toBe(model.get(member.personnelId));
              expect(member.isTenantAdmin).toBe(false);
            }

            // Personnel yang gagal ditambahkan tidak tertulis setengah.
            const strays = await db
              .select({ id: schema.personnel.id })
              .from(schema.personnel)
              .where(
                inArray(
                  schema.personnel.email,
                  ops.map((_, i) => `pbt.${iteration}.${i}@berca.co.id`),
                ),
              );
            expect(strays.map((s) => s.id).sort()).toEqual([...ids].sort());

            const [personnelTotal] = await db
              .select({ value: count() })
              .from(schema.personnel);
            const [memberTotal] = await db
              .select({ value: count() })
              .from(schema.tenantMembers)
              .where(eq(schema.tenantMembers.tenantId, FIRST_TENANT_ID));
            expect(memberTotal?.value).toBe(personnelTotal?.value);
          }
        },
      ),
      { numRuns: d1Runs() },
    );
  }, 600_000);
});
