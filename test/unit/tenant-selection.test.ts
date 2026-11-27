import fc from "fast-check";
import { describe, expect, it } from "vitest";
import type { TenantRef } from "../../shared/types";
import {
  computeAccess,
  parseTenantHeader,
  resolveSelection,
} from "../../worker/tenant-selection";

const POOL = ["tnt_a", "tnt_b", "tnt_c", "tnt_d", "tnt_e"];

const tenantsArb = fc.uniqueArray(
  fc.record({
    id: fc.constantFrom(...POOL),
    name: fc.constantFrom("Alpha", "Beta", "Gamma", "TPS 1", "TPS 2"),
    status: fc.constantFrom("active" as const, "archived" as const),
  }),
  { selector: (t) => t.id, maxLength: POOL.length },
);

const membershipsArb = fc.uniqueArray(
  fc.record({ tenantId: fc.constantFrom(...POOL), active: fc.boolean() }),
  { selector: (m) => m.tenantId, maxLength: POOL.length },
);

/** ID untuk pilihan tersimpan dan header: dari pool atau ID asing. */
const idArb = fc.constantFrom(...POOL, "tnt_x", "tnt_y");

/** Header mentah: tidak dikirim, format salah, atau daftar ID (boleh duplikat). */
const rawHeaderArb = fc.oneof(
  fc.constant(undefined),
  fc.constantFrom(
    "",
    ",",
    "tnt_a,,tnt_b",
    " , tnt_a",
    "x".repeat(65),
    Array.from({ length: 101 }, (_, i) => `t${i}`).join(","),
  ),
  fc.array(idArb, { minLength: 1, maxLength: 6 }).map((ids) => ids.join(",")),
  fc
    .array(idArb, { minLength: 1, maxLength: 6 })
    .map((ids) => ids.map((id) => ` ${id} `).join(",")),
);

function sortedIds(refs: readonly TenantRef[]): string[] {
  return refs.map((t) => t.id).sort();
}

describe("resolusi Pilihan_Tenant", () => {
  // Feature: multi-tenant, Property 1: Resolusi Pilihan_Tenant
  it("computeAccess dan resolveSelection sesuai model", () => {
    fc.assert(
      fc.property(
        tenantsArb,
        membershipsArb,
        fc.boolean(),
        fc.array(idArb, { maxLength: 6 }),
        rawHeaderArb,
        (tenants, memberships, isAdmin, stored, rawHeader) => {
          const access = computeAccess({ isAdmin, tenants, memberships });

          // Model Tenant_Akses.
          const expectedAccess = tenants
            .filter((t) => t.status === "active")
            .filter(
              (t) =>
                isAdmin ||
                memberships.some((m) => m.tenantId === t.id && m.active),
            )
            .map((t) => t.id)
            .sort();
          expect(sortedIds(access)).toEqual(expectedAccess);
          // Urut nama.
          const names = access.map((t) => t.name);
          expect(names).toEqual(
            [...names].sort((a, b) => a.localeCompare(b, "id")),
          );

          const header = parseTenantHeader(rawHeader);
          const result = resolveSelection(header, stored, access);
          const accessIds = new Set(access.map((t) => t.id));

          if (access.length === 0) {
            expect(result).toEqual({ ok: true, selected: [] });
            return;
          }

          if (rawHeader !== undefined) {
            const parts = rawHeader.split(",").map((p) => p.trim());
            const unique = [...new Set(parts)];
            const invalid =
              parts.some((p) => p.length === 0 || p.length > 64) ||
              unique.length > 100;
            if (invalid) {
              expect(result).toEqual({ ok: false, code: "validation" });
              return;
            }
            if (!unique.every((id) => accessIds.has(id))) {
              expect(result).toEqual({ ok: false, code: "forbidden" });
              return;
            }
            expect(result).toEqual({ ok: true, selected: unique });
            return;
          }

          const kept = [...new Set(stored)].filter((id) => accessIds.has(id));
          const expected = kept.length > 0 ? kept : access.map((t) => t.id);
          expect(result).toEqual({ ok: true, selected: expected });

          // Hasil sukses selalu subset tidak kosong dari access.
          if (result.ok) {
            expect(result.selected.length).toBeGreaterThan(0);
            expect(result.selected.every((id) => accessIds.has(id))).toBe(true);
            expect(new Set(result.selected).size).toBe(result.selected.length);
          }
        },
      ),
      { numRuns: 100 },
    );
  });

  // Feature: multi-tenant, Property 1: Resolusi Pilihan_Tenant
  it("menyimpan lalu me-resolve tanpa header mengembalikan pilihan yang disimpan", () => {
    fc.assert(
      fc.property(
        tenantsArb,
        membershipsArb,
        fc.boolean(),
        fc.array(fc.nat(), { minLength: 1, maxLength: 5 }),
        (tenants, memberships, isAdmin, picks) => {
          const access = computeAccess({ isAdmin, tenants, memberships });
          fc.pre(access.length > 0);
          // Pilihan yang valid: subset tidak kosong dari access.
          const chosen = [
            ...new Set(
              picks.map((i) => (access[i % access.length] as TenantRef).id),
            ),
          ];
          const saved = resolveSelection(
            { kind: "ids", ids: chosen },
            [],
            access,
          );
          expect(saved).toEqual({ ok: true, selected: chosen });
          if (!saved.ok) return;

          const reloaded = resolveSelection(
            { kind: "absent" },
            saved.selected,
            access,
          );
          expect(reloaded).toEqual({ ok: true, selected: chosen });
        },
      ),
      { numRuns: 100 },
    );
  });
});

describe("parseTenantHeader", () => {
  it("membedakan header tidak ada, salah, dan valid", () => {
    expect(parseTenantHeader(undefined)).toEqual({ kind: "absent" });
    expect(parseTenantHeader("")).toEqual({ kind: "invalid" });
    expect(parseTenantHeader("a,,b")).toEqual({ kind: "invalid" });
    expect(parseTenantHeader("x".repeat(65))).toEqual({ kind: "invalid" });
    expect(parseTenantHeader("x".repeat(64))).toEqual({
      kind: "ids",
      ids: ["x".repeat(64)],
    });
    expect(parseTenantHeader(" a , b ,a")).toEqual({
      kind: "ids",
      ids: ["a", "b"],
    });
    const hundred = Array.from({ length: 100 }, (_, i) => `t${i}`);
    expect(parseTenantHeader([...hundred, "t0"].join(","))).toEqual({
      kind: "ids",
      ids: hundred,
    });
    expect(parseTenantHeader([...hundred, "t100"].join(","))).toEqual({
      kind: "invalid",
    });
  });
});
