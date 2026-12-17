// Property test hapus permanen Tenant (multi-tenant task 24, Property 21).
// Setiap iterasi membuat Tenant diarsip X dan 1 sampai 2 Tenant lain dengan
// dataset acak (insert langsung), lalu memanggil `deleteTenant` lewat service
// dengan actor Admin_Global seed. Isi semua tabel dibandingkan sebelum dan
// sesudah: nama yang tidak sama persis tidak mengubah apa pun, nama yang sama
// persis hanya menghapus baris Tenant X (dan mengosongkan produk sertifikasi
// yang menunjuk produk X), dan ulangan tidak mengubah apa pun.
import { env } from "cloudflare:workers";
import type { BatchItem } from "drizzle-orm/batch";
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import type { Actor } from "../../shared/types";
import { getDb, schema } from "../../worker/db/client";
import { AppError } from "../../worker/errors";
import type { ServiceCtx } from "../../worker/services/context";
import { deleteTenant } from "../../worker/services/tenants";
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

let clock = Date.now();

function adminCtx(): ServiceCtx {
  clock += 10;
  return createServiceCtxForTest(seedAdmin, {
    now: clock,
    tenants: { access: [], selected: [], memberships: [] },
  });
}

async function attempt(run: () => Promise<unknown>): Promise<string | null> {
  try {
    await run();
    return null;
  } catch (error) {
    if (error instanceof AppError) return error.code;
    throw error;
  }
}

const STAGES = ["presentation", "demo_solution"] as const;

type TenantSpec = {
  products: number;
  members: number;
  projects: {
    productMask: number;
    stages: number;
    activities: number;
    evidence: boolean;
    deleted: boolean;
  }[];
  looseActivities: number;
  selections: number;
  audits: number;
  certifications: number;
};

const tenantSpecArb: fc.Arbitrary<TenantSpec> = fc.record({
  products: fc.integer({ min: 1, max: 3 }),
  members: fc.integer({ min: 0, max: 3 }),
  projects: fc.array(
    fc.record({
      productMask: fc.integer({ min: 0, max: 7 }),
      stages: fc.integer({ min: 0, max: 2 }),
      activities: fc.integer({ min: 0, max: 2 }),
      evidence: fc.boolean(),
      deleted: fc.boolean(),
    }),
    { maxLength: 3 },
  ),
  looseActivities: fc.integer({ min: 0, max: 2 }),
  selections: fc.integer({ min: 0, max: 3 }),
  audits: fc.integer({ min: 0, max: 3 }),
  certifications: fc.integer({ min: 0, max: 2 }),
});

type Variant = "lower" | "upper" | "lead" | "trail" | "double";

function wrongName(name: string, variant: Variant): string {
  switch (variant) {
    case "lower":
      return name.toLowerCase();
    case "upper":
      return name.toUpperCase();
    case "lead":
      return ` ${name}`;
    case "trail":
      return `${name} `;
    case "double":
      return name.replace(" ", "  ");
  }
}

function uid(prefix: string): string {
  return `${prefix}_td_${crypto.randomUUID()}`;
}

async function insertPerson(): Promise<string> {
  const id = uid("psn");
  await db()
    .insert(schema.personnel)
    .values({
      id,
      email: `${id}@berca.co.id`,
      fullName: `Personnel ${id.slice(-6)}`,
      shortName: id.slice(-6),
      role: "manager",
      isAdmin: false,
      active: true,
    });
  return id;
}

/** Isi satu Tenant sesuai spec. `owner` pemilik project, aktivitas, dan sertifikasi. */
async function fillTenant(
  tenantId: string,
  spec: TenantSpec,
  owner: string,
): Promise<void> {
  const d = db();
  const now = Date.now();
  const productIds: string[] = [];
  for (let i = 0; i < spec.products; i += 1) {
    productIds.push(await insertProduct({ tenantId }));
  }
  const members: string[] = [];
  for (let i = 0; i < spec.members; i += 1) members.push(await insertPerson());

  const statements: BatchItem<"sqlite">[] = [];
  for (const [i, pid] of members.entries()) {
    statements.push(
      d.insert(schema.tenantMembers).values({
        tenantId,
        personnelId: pid,
        isTenantAdmin: i === 0,
        active: true,
        createdAt: now,
        updatedAt: now + i,
      }),
      d.insert(schema.personnelProducts).values({
        personnelId: pid,
        productId: productIds[i % productIds.length] as string,
        assignedAt: now,
        tenantId,
      }),
    );
  }
  for (const pid of members.slice(0, spec.selections)) {
    statements.push(
      d.insert(schema.personnelTenantSelections).values({
        personnelId: pid,
        tenantId,
      }),
    );
  }
  for (const project of spec.projects) {
    const customerId = uid("cus");
    const projectId = uid("prj");
    statements.push(
      d.insert(schema.customers).values({
        id: customerId,
        name: `Customer ${customerId}`,
        normalizedName: `customer ${customerId}`,
        createdBy: owner,
        createdAt: now,
        updatedAt: now,
      }),
      d.insert(schema.projects).values({
        id: projectId,
        customerId,
        ownerId: owner,
        currentStage: "presentation",
        createdBy: owner,
        createdAt: now,
        updatedAt: now,
        deletedAt: project.deleted ? now : null,
        tenantId,
      }),
    );
    for (const [j, productId] of productIds.entries()) {
      if ((project.productMask & (1 << j)) === 0) continue;
      statements.push(
        d.insert(schema.projectProducts).values({
          projectId,
          productId,
          tenantId,
        }),
      );
    }
    for (const stage of STAGES.slice(0, project.stages)) {
      statements.push(
        d.insert(schema.projectStages).values({
          id: uid("stg"),
          projectId,
          stage,
          date: "2026-05-04",
          createdBy: owner,
          createdAt: now,
          tenantId,
        }),
      );
    }
    for (let k = 0; k < project.activities; k += 1) {
      const activityId = uid("act");
      statements.push(
        d.insert(schema.activities).values({
          id: activityId,
          personnelId: owner,
          typeId: "meeting",
          date: "2026-05-05",
          summary: `Aktivitas ${activityId}`,
          source: "manual",
          projectId,
          createdBy: owner,
          createdAt: now,
          updatedAt: now,
          tenantId,
        }),
      );
      if (project.evidence) {
        statements.push(
          d.insert(schema.evidence).values({
            id: uid("evd"),
            activityId,
            projectId,
            kind: "link",
            url: `https://example.com/${activityId}`,
            createdBy: owner,
            createdAt: now,
            tenantId,
          }),
        );
      }
    }
  }
  for (let k = 0; k < spec.looseActivities; k += 1) {
    const activityId = uid("act");
    statements.push(
      d.insert(schema.activities).values({
        id: activityId,
        personnelId: owner,
        typeId: "meeting",
        date: "2026-05-06",
        summary: `Aktivitas lepas ${activityId}`,
        source: "manual",
        createdBy: owner,
        createdAt: now,
        updatedAt: now,
        tenantId,
      }),
      d.insert(schema.evidence).values({
        id: uid("evd"),
        activityId,
        kind: "link",
        url: `https://example.com/${activityId}`,
        createdBy: owner,
        createdAt: now,
        tenantId,
      }),
    );
  }
  for (let k = 0; k < spec.audits; k += 1) {
    statements.push(
      d.insert(schema.auditLog).values({
        id: uid("aud"),
        actorPersonnelId: owner,
        source: "manual",
        entity: "project",
        entityId: uid("prj"),
        action: "update",
        changesJson: "{}",
        at: now,
        tenantId,
      }),
    );
  }
  for (let k = 0; k < spec.certifications; k += 1) {
    const certificationId = uid("crt");
    statements.push(
      d.insert(schema.certifications).values({
        id: certificationId,
        personnelId: owner,
        issuer: `Issuer ${certificationId}`,
        productId: productIds[k % productIds.length] as string,
        name: `Sertifikasi ${certificationId}`,
        kind: "certification",
        status: "pass",
        date: "2026-04-01",
        expiry: null,
        createdAt: now,
        updatedAt: now,
      }),
    );
  }
  const [first, ...rest] = statements;
  if (first) await d.batch([first, ...rest]);
}

/** Isi semua tabel, urutan baris dinormalisasi. */
async function snapshot() {
  const d = db();
  const results = await d.batch([
    d.select().from(schema.tenants),
    d.select().from(schema.tenantMembers),
    d.select().from(schema.personnelTenantSelections),
    d.select().from(schema.products),
    d.select().from(schema.personnelProducts),
    d.select().from(schema.projects),
    d.select().from(schema.projectProducts),
    d.select().from(schema.projectStages),
    d.select().from(schema.activities),
    d.select().from(schema.evidence),
    d.select().from(schema.certifications),
    d.select().from(schema.auditLog),
    d.select().from(schema.customers),
    d.select().from(schema.salesPeople),
    d.select().from(schema.salesDivisions),
    d.select().from(schema.activityTypes),
    d.select().from(schema.suggestions),
    d.select().from(schema.chatThreads),
    d.select().from(schema.chatMessages),
    d.select().from(schema.aiUsage),
    d.select().from(schema.personnel),
  ]);
  const sorted = results.map((rows) =>
    [...(rows as object[])].sort((a, b) =>
      JSON.stringify(a).localeCompare(JSON.stringify(b)),
    ),
  );
  const [
    tenants,
    tenantMembers,
    personnelTenantSelections,
    products,
    personnelProducts,
    projects,
    projectProducts,
    projectStages,
    activities,
    evidence,
    certifications,
    auditLog,
    ...shared
  ] = sorted;
  return {
    tenants: tenants as (typeof schema.tenants.$inferSelect)[],
    tenantMembers: tenantMembers as { tenantId: string }[],
    personnelTenantSelections: personnelTenantSelections as {
      tenantId: string;
    }[],
    products: products as { id: string; tenantId: string }[],
    personnelProducts: personnelProducts as { tenantId: string }[],
    projects: projects as { tenantId: string }[],
    projectProducts: projectProducts as { tenantId: string }[],
    projectStages: projectStages as { tenantId: string }[],
    activities: activities as { tenantId: string }[],
    evidence: evidence as { tenantId: string }[],
    certifications:
      certifications as (typeof schema.certifications.$inferSelect)[],
    auditLog: auditLog as (typeof schema.auditLog.$inferSelect)[],
    shared,
  };
}

const OWNED = [
  "tenantMembers",
  "personnelTenantSelections",
  "products",
  "personnelProducts",
  "projects",
  "projectProducts",
  "projectStages",
  "activities",
  "evidence",
] as const;

describe("Property 21: Hapus permanen tepat, aman diulang, dan tercatat", () => {
  it("nama tidak sama persis tidak mengubah apa pun; nama sama persis hanya menghapus Tenant X; ulangan tanpa efek", async () => {
    await fc.assert(
      fc.asyncProperty(
        tenantSpecArb,
        fc.array(tenantSpecArb, { minLength: 1, maxLength: 2 }),
        fc.constantFrom<Variant>("lower", "upper", "lead", "trail", "double"),
        async (xSpec, otherSpecs, variant) => {
          const owner = await insertPerson();
          const name = `Tim Hapus ${crypto.randomUUID().slice(0, 8)}`;
          const x = await insertTenant({ name, status: "archived" });
          await fillTenant(x, xSpec, owner);
          for (const spec of otherSpecs) {
            await fillTenant(await insertTenant(), spec, owner);
          }

          const before = await snapshot();

          // Nama tidak sama persis: 400 tanpa perubahan (Req 17.3).
          const wrong = await attempt(() =>
            deleteTenant(adminCtx(), x, {
              confirm_name: wrongName(name, variant),
            }),
          );
          expect(wrong).toBe("validation");
          expect(await snapshot()).toEqual(before);

          // Nama sama persis.
          const ctx = adminCtx();
          expect(await deleteTenant(ctx, x, { confirm_name: name })).toEqual({
            id: x,
          });
          const after = await snapshot();

          // Tidak ada baris Tenant X, baris Tenant lain identik (Req 17.4).
          expect(after.tenants).toEqual(
            before.tenants.filter((t) => t.id !== x),
          );
          for (const key of OWNED) {
            const rows = after[key] as { tenantId: string }[];
            expect(
              rows.some((row) => row.tenantId === x),
              key,
            ).toBe(false);
            expect(rows, key).toEqual(
              (before[key] as { tenantId: string }[]).filter(
                (row) => row.tenantId !== x,
              ),
            );
          }

          // Sertifikasi tetap ada, produk X dikosongkan (Req 17.5).
          const xProducts = new Set(
            before.products.filter((p) => p.tenantId === x).map((p) => p.id),
          );
          const expectedCerts = before.certifications
            .map((row) =>
              row.productId !== null && xProducts.has(row.productId)
                ? { ...row, productId: null, updatedAt: ctx.now }
                : row,
            )
            .sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b)));
          expect(after.certifications).toEqual(expectedCerts);

          // Data_Bersama, saran, chat, ai_usage, dan personnel identik (Req 17.6).
          expect(after.shared).toEqual(before.shared);

          // Audit: baris X hilang, tepat satu entri `tenant` `delete` baru
          // tanpa Tenant dengan jumlah sebelum hapus (Req 17.7).
          const beforeIds = new Set(before.auditLog.map((row) => row.id));
          const added = after.auditLog.filter((row) => !beforeIds.has(row.id));
          expect(after.auditLog.filter((row) => beforeIds.has(row.id))).toEqual(
            before.auditLog.filter((row) => row.tenantId !== x),
          );
          expect(added).toHaveLength(1);
          const [entry] = added;
          expect(entry).toMatchObject({
            entity: "tenant",
            entityId: x,
            action: "delete",
            tenantId: null,
          });
          const ofX = (rows: { tenantId: string | null }[]) =>
            rows.filter((row) => row.tenantId === x).length;
          expect(JSON.parse(entry?.changesJson ?? "{}")).toEqual({
            tenant_id: x,
            name,
            counts: {
              evidence: ofX(before.evidence),
              activities: ofX(before.activities),
              project_stages: ofX(before.projectStages),
              project_products: ofX(before.projectProducts),
              projects: ofX(before.projects),
              // Property ini tidak membuat komentar atau lampiran deal.
              project_comments: 0,
              project_attachments: 0,
              personnel_products: ofX(before.personnelProducts),
              certifications_product_cleared: before.certifications.filter(
                (row) => row.productId !== null && xProducts.has(row.productId),
              ).length,
              products: ofX(before.products),
              personnel_tenant_selections: ofX(
                before.personnelTenantSelections,
              ),
              tenant_members: ofX(before.tenantMembers),
              audit_log: ofX(before.auditLog),
            },
          });

          // Ulangan: Tenant sudah tidak ada, tanpa tulisan (Req 17.8).
          const again = await attempt(() =>
            deleteTenant(adminCtx(), x, { confirm_name: name }),
          );
          expect(again).toBe("not_found");
          expect(await snapshot()).toEqual(after);
        },
      ),
      { numRuns: d1Runs() },
    );
  });
});
