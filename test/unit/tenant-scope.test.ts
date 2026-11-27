import fc from "fast-check";
import { describe, expect, it } from "vitest";
import type { Actor } from "../../shared/types";
import type { Db } from "../../worker/db/client";
import { AppError } from "../../worker/errors";
import type { ServiceCtx } from "../../worker/services/context";
import { resolveWriteTenant, roleIn } from "../../worker/services/tenant-scope";

const POOL = ["tnt_a", "tnt_b", "tnt_c", "tnt_d"];

const actor: Actor = {
  personnelId: "psn_x",
  userId: "usr_x",
  email: "x@berca.co.id",
  fullName: "X",
  shortName: "X",
  role: "staff",
  isAdmin: false,
};

function ctxWith(
  selected: string[],
  memberships: ServiceCtx["tenants"]["memberships"] = [],
): ServiceCtx {
  return {
    // Fungsi yang diuji tidak menyentuh database.
    db: {} as Db,
    actor,
    source: "manual",
    now: 0,
    tenants: {
      access: selected.map((id) => ({ id, name: id })),
      selected,
      memberships,
    },
  };
}

function catchError(fn: () => unknown): unknown {
  try {
    fn();
  } catch (error) {
    return error;
  }
  return undefined;
}

describe("resolveWriteTenant", () => {
  // Feature: multi-tenant, Property 2: Resolusi Tenant untuk data baru
  it("mengikuti aturan Tenant data baru", () => {
    fc.assert(
      fc.property(
        fc.uniqueArray(fc.constantFrom(...POOL), {
          minLength: 1,
          maxLength: POOL.length,
        }),
        fc.option(fc.constantFrom(...POOL, "tnt_luar", ""), {
          nil: undefined,
        }),
        (selected, requested) => {
          const ctx = ctxWith(selected);
          const filled = requested !== undefined && requested !== "";
          const expectOk = filled
            ? selected.includes(requested)
            : selected.length === 1;

          if (expectOk) {
            const expected = filled ? requested : selected[0];
            expect(resolveWriteTenant(ctx, requested)).toBe(expected);
            return;
          }
          const error = catchError(() => resolveWriteTenant(ctx, requested));
          expect(error).toBeInstanceOf(AppError);
          expect((error as AppError).code).toBe("validation");
          expect((error as AppError).fields).toEqual({
            tenant_id: "Pilih tim.",
          });
        },
      ),
      { numRuns: 100 },
    );
  });
});

describe("roleIn", () => {
  it("membaca peran dari keanggotaan aktif", () => {
    const ctx = ctxWith(
      ["tnt_a", "tnt_b"],
      [
        { tenantId: "tnt_a", isTenantAdmin: false },
        { tenantId: "tnt_b", isTenantAdmin: true },
      ],
    );
    expect(roleIn(ctx, "tnt_a")).toBe("member");
    expect(roleIn(ctx, "tnt_b")).toBe("tenant_admin");
    expect(roleIn(ctx, "tnt_c")).toBe("none");
  });
});
