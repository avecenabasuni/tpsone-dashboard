// Property 14 (design.md multi-tenant): visibilitas sertifikasi mengikuti
// keanggotaan pemilik. Setiap iterasi membuat 3 Tenant dan beberapa personnel
// baru (ID unik per iterasi), menjalankan urutan operasi keanggotaan acak lewat
// helper `test/helpers/tenant-fixtures.ts` (rute keanggotaan baru ada di
// Tahap_2), lalu membandingkan daftar sertifikasi, panel expiring, saran
// penerbit, dan Rekap_Training untuk setiap Pilihan_Tenant dengan model
// referensi.
import { env } from "cloudflare:workers";
import { eq } from "drizzle-orm";
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import type { Actor, TenantRef } from "../../shared/types";
import { getDb, schema } from "../../worker/db/client";
import {
  listCertifications,
  listExpiringCertifications,
  listIssuers,
} from "../../worker/services/certifications";
import { reportSummary } from "../../worker/services/reports";
import { d1Runs } from "../helpers/fc-runs";
import { jakartaOffset } from "../helpers/project-fixtures";
import { createServiceCtxForTest } from "../helpers/service-ctx";
import {
  addMembership,
  deactivateMembership,
  insertTenant,
  moveMembership,
  resignPersonnel,
} from "../helpers/tenant-fixtures";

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

const TENANTS = 3;

type Role = "staff" | "manager";

type Op =
  | { kind: "add"; person: number; tenant: number }
  | { kind: "deactivate"; person: number; tenant: number }
  | { kind: "move"; person: number; from: number; to: number }
  | { kind: "resign"; person: number }
  | { kind: "reactivate"; person: number; tenant: number };

const tenantIdx = fc.nat({ max: TENANTS - 1 });

const opArb = (people: number): fc.Arbitrary<Op> => {
  const person = fc.nat({ max: people - 1 });
  return fc.oneof(
    fc.record({ kind: fc.constant("add" as const), person, tenant: tenantIdx }),
    fc.record({
      kind: fc.constant("deactivate" as const),
      person,
      tenant: tenantIdx,
    }),
    fc.record({
      kind: fc.constant("move" as const),
      person,
      from: tenantIdx,
      to: tenantIdx,
    }),
    fc.record({ kind: fc.constant("resign" as const), person }),
    fc.record({
      kind: fc.constant("reactivate" as const),
      person,
      tenant: tenantIdx,
    }),
  );
};

type PersonSpec = {
  role: Role;
  /** Sertifikasi: expiry kosong atau dalam beberapa hari ke depan. */
  certs: (number | null)[];
};

const scenarioArb = fc
  .array(
    fc.record({
      role: fc.constantFrom<Role>("staff", "manager"),
      certs: fc.array(fc.option(fc.integer({ min: 0, max: 20 })), {
        maxLength: 2,
      }),
    }),
    { minLength: 1, maxLength: 4 },
  )
  .chain((people: PersonSpec[]) =>
    fc.record({
      people: fc.constant(people),
      ops: fc.array(opArb(people.length), { minLength: 1, maxLength: 10 }),
    }),
  );

/** Model keanggotaan satu personnel. `seq` mengikuti urutan `updated_at`. */
type ModelPerson = {
  id: string;
  role: Role;
  active: boolean;
  memberships: Map<string, { active: boolean; seq: number }>;
  seq: number;
};

function activeTenants(person: ModelPerson): string[] {
  return [...person.memberships]
    .filter(([, m]) => m.active)
    .map(([tenantId]) => tenantId);
}

/** Keanggotaan_Terakhir: `seq` terbesar, seri dipecah `tenant_id` terkecil. */
function lastMembership(person: ModelPerson): string | undefined {
  let best: { tenantId: string; seq: number } | undefined;
  for (const [tenantId, m] of person.memberships) {
    if (
      !best ||
      m.seq > best.seq ||
      (m.seq === best.seq && tenantId < best.tenantId)
    ) {
      best = { tenantId, seq: m.seq };
    }
  }
  return best?.tenantId;
}

/** Tenant terpilih tempat sertifikasi personnel terlihat (Req 8.2). */
function visibleIn(person: ModelPerson, selected: string[]): string[] {
  if (person.active) {
    return activeTenants(person).filter((t) => selected.includes(t));
  }
  const last = lastMembership(person);
  return last !== undefined && selected.includes(last) ? [last] : [];
}

/** Semua subset tidak kosong dari daftar Tenant. */
function nonEmptySubsets(ids: string[]): string[][] {
  const out: string[][] = [];
  for (let mask = 1; mask < 1 << ids.length; mask += 1) {
    out.push(ids.filter((_, i) => (mask & (1 << i)) !== 0));
  }
  return out;
}

let iteration = 0;

describe("visibilitas sertifikasi per keanggotaan pemilik", () => {
  // Feature: multi-tenant, Property 14: Visibilitas sertifikasi mengikuti keanggotaan pemilik
  it("daftar, panel expiring, dan saran penerbit sama dengan model", async () => {
    const db = getDb(env);
    await fc.assert(
      fc.asyncProperty(scenarioArb, async ({ people, ops }) => {
        iteration += 1;
        const tag = `p14_${iteration}_${crypto.randomUUID().slice(0, 6)}`;

        // Nama mengikuti urutan id, supaya urutan `tenants` di view mudah dimodelkan.
        const tenantRefs: TenantRef[] = [];
        for (let i = 0; i < TENANTS; i += 1) {
          const id = `tnt_${tag}_${i}`;
          const name = `Tim ${tag} ${i}`;
          await insertTenant({ id, name });
          tenantRefs.push({ id, name });
        }
        const tenantIds = tenantRefs.map((t) => t.id);

        const model: ModelPerson[] = [];
        const certs: {
          id: string;
          owner: number;
          issuer: string;
          expiring: boolean;
        }[] = [];
        for (const [index, spec] of people.entries()) {
          const id = `psn_${tag}_${index}`;
          await db.insert(schema.personnel).values({
            id,
            email: `${tag}.${index}@berca.co.id`,
            fullName: `PBT ${tag} ${index}`,
            shortName: `P${index}`,
            role: spec.role,
            isAdmin: false,
            active: true,
          });
          const person: ModelPerson = {
            id,
            role: spec.role,
            active: true,
            memberships: new Map(),
            seq: 0,
          };
          // Setiap personnel mulai sebagai Anggota aktif satu Tenant.
          const home = tenantIds[index % TENANTS] as string;
          await addMembership(id, home);
          person.seq += 1;
          person.memberships.set(home, { active: true, seq: person.seq });
          model.push(person);

          for (const [c, days] of spec.certs.entries()) {
            const certId = `crt_${tag}_${index}_${c}`;
            const issuer = `Penerbit ${tag} ${index} ${c}`;
            const now = Date.now();
            await db.insert(schema.certifications).values({
              id: certId,
              personnelId: id,
              issuer,
              productId: null,
              name: `Sertifikasi ${tag} ${index} ${c}`,
              kind: "certification",
              status: "pass",
              date: jakartaOffset(-30),
              expiry: days === null ? null : jakartaOffset(days),
              createdAt: now,
              updatedAt: now,
            });
            certs.push({
              id: certId,
              owner: index,
              issuer,
              expiring: days !== null,
            });
          }
        }

        // Operasi keanggotaan. Operasi yang melanggar aturan (staff aktif di
        // dua Tenant, keanggotaan personnel nonaktif) dilewati, seperti
        // service menolaknya.
        for (const op of ops) {
          const person = model[op.person];
          if (!person) continue;
          const touch = (tenantId: string, active: boolean) => {
            person.seq += 1;
            person.memberships.set(tenantId, { active, seq: person.seq });
          };
          if (op.kind === "add") {
            const tenantId = tenantIds[op.tenant] as string;
            const others = activeTenants(person).filter((t) => t !== tenantId);
            if (!person.active || (person.role === "staff" && others.length))
              continue;
            await addMembership(person.id, tenantId);
            touch(tenantId, true);
          } else if (op.kind === "deactivate") {
            const tenantId = tenantIds[op.tenant] as string;
            if (!person.memberships.get(tenantId)?.active) continue;
            await deactivateMembership(person.id, tenantId);
            touch(tenantId, false);
          } else if (op.kind === "move") {
            const from = tenantIds[op.from] as string;
            const to = tenantIds[op.to] as string;
            if (
              from === to ||
              !person.active ||
              !person.memberships.get(from)?.active ||
              person.memberships.get(to)?.active
            )
              continue;
            await moveMembership(person.id, from, to);
            touch(from, false);
            touch(to, true);
          } else if (op.kind === "resign") {
            if (!person.active) continue;
            await resignPersonnel(person.id);
            person.active = false;
            const active = activeTenants(person);
            if (active.length > 0) {
              person.seq += 1;
              for (const tenantId of active) {
                person.memberships.set(tenantId, {
                  active: false,
                  seq: person.seq,
                });
              }
            }
          } else {
            if (person.active) continue;
            const tenantId = tenantIds[op.tenant] as string;
            await db
              .update(schema.personnel)
              .set({ active: true })
              .where(eq(schema.personnel.id, person.id));
            person.active = true;
            await addMembership(person.id, tenantId);
            touch(tenantId, true);
          }
        }

        for (const selected of nonEmptySubsets(tenantIds)) {
          const ctx = createServiceCtxForTest(seedAdmin, {
            tenants: { access: tenantRefs, selected, memberships: [] },
          });
          const expected = certs.filter(
            (cert) =>
              visibleIn(model[cert.owner] as ModelPerson, selected).length > 0,
          );
          const expectedIds = expected.map((c) => c.id).sort();

          const list = await listCertifications(ctx, {});
          const listIds = list.map((item) => item.id);
          // Paling banyak sekali per sertifikasi (Req 8.10).
          expect(new Set(listIds).size).toBe(listIds.length);
          expect([...listIds].sort()).toEqual(expectedIds);
          for (const item of list) {
            const owner = certs.find((c) => c.id === item.id)?.owner ?? -1;
            const visible = visibleIn(model[owner] as ModelPerson, selected);
            expect(item.tenants.map((t) => t.id)).toEqual(
              tenantIds.filter((t) => visible.includes(t)),
            );
          }

          const expiring = await listExpiringCertifications(ctx, {
            withinDays: 30,
            limit: 100,
          });
          const expiringIds = expiring.map((item) => item.id);
          expect(new Set(expiringIds).size).toBe(expiringIds.length);
          expect([...expiringIds].sort()).toEqual(
            expected
              .filter((c) => c.expiring)
              .map((c) => c.id)
              .sort(),
          );

          const issuers = await listIssuers(ctx);
          expect([...issuers].sort()).toEqual(
            expected.map((c) => c.issuer).sort(),
          );

          // Rekap_Training (periode ALL): setiap sertifikasi yang terlihat
          // dihitung tepat sekali, juga untuk pemilik yang aktif di beberapa
          // Tenant terpilih. Baris laporan hanya untuk staff aktif dan
          // personnel yang punya data (Req 2.9), jadi sertifikasi manager aktif
          // tidak masuk rekap (sama dengan perilaku sebelum multi-tenant).
          const summary = await reportSummary(ctx, { month: "ALL" });
          const recapIds = summary.cert_recap.rows.map((r) => r.personnel.id);
          expect(new Set(recapIds).size).toBe(recapIds.length);
          const counted = expected.filter((cert) => {
            const owner = model[cert.owner] as ModelPerson;
            return !(owner.active && owner.role === "manager");
          });
          for (const row of summary.cert_recap.rows) {
            const mine = counted.filter(
              (cert) =>
                (model[cert.owner] as ModelPerson).id === row.personnel.id,
            );
            expect(row.certification).toBe(mine.length);
            expect(row.certification_passed).toBe(mine.length);
            expect(row.training).toBe(0);
          }
          expect(summary.cert_recap.total.certification).toBe(counted.length);
          for (const cert of counted) {
            const ownerId = (model[cert.owner] as ModelPerson).id;
            expect(recapIds).toContain(ownerId);
          }
        }
      }),
      { numRuns: d1Runs() },
    );
  }, 900_000);
});
