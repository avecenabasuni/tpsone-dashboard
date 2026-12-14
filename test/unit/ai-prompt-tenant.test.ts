import fc from "fast-check";
import { describe, expect, it } from "vitest";
import type { Actor, TenantRef, TenantScope } from "../../shared/types";
import { buildSystemPrompt } from "../../worker/ai/prompt";
import type { TeamPerson } from "../../worker/services/team";

const actor: Actor = {
  personnelId: "psn_actor",
  userId: "usr_actor",
  email: "actor.zz@berca.co.id",
  fullName: "Actor Manager",
  shortName: "Mgr",
  role: "manager",
  isAdmin: false,
};

type Scenario = {
  tenants: TenantRef[];
  /** Indeks Tenant di tiap keanggotaan aktif per orang (bisa kosong). */
  people: { memberOf: number[]; role: "staff" | "manager" }[];
  selected: number[];
};

const scenarioArb: fc.Arbitrary<Scenario> = fc
  .integer({ min: 1, max: 4 })
  .chain((tenantCount) =>
    fc.record({
      tenants: fc.constant(
        Array.from({ length: tenantCount }, (_, i) => ({
          id: `tnt_q${i}`,
          name: `Tim Uji ${String.fromCharCode(65 + i)}${i}`,
        })),
      ),
      people: fc.array(
        fc.record({
          memberOf: fc.uniqueArray(
            fc.integer({ min: 0, max: tenantCount - 1 }),
            { maxLength: tenantCount },
          ),
          role: fc.constantFrom("staff" as const, "manager" as const),
        }),
        { maxLength: 8 },
      ),
      selected: fc.uniqueArray(fc.integer({ min: 0, max: tenantCount - 1 }), {
        minLength: 1,
        maxLength: tenantCount,
      }),
    }),
  );

describe("buildSystemPrompt per Tenant terpilih", () => {
  // Feature: multi-tenant, Property 15: System prompt hanya memuat tim terpilih
  it("memuat Anggota aktif dan nama Tenant terpilih, tanpa email di luar pilihan", () => {
    fc.assert(
      fc.property(scenarioArb, (scenario) => {
        const selectedIds = new Set(
          scenario.selected.map((i) => scenario.tenants[i]?.id),
        );
        const tenants: TenantScope = {
          access: scenario.tenants,
          selected: [...selectedIds].filter((id): id is string => !!id),
          memberships: [],
        };
        // Meniru `loadTeam`: hanya Anggota aktif Tenant terpilih, dengan
        // Tenant terpilih mereka.
        const everyone = scenario.people.map((person, i) => ({
          email: `u${i}.zz@berca.co.id`,
          fullName: `Orang Uji ${i}x`,
          shortName: `Ou${i}x`,
          role: person.role,
          member: person.memberOf
            .map((t) => scenario.tenants[t])
            .filter((t): t is TenantRef => !!t),
        }));
        const team: TeamPerson[] = [];
        const outside: string[] = [];
        everyone.forEach((person, i) => {
          const inSelection = person.member.filter((t) =>
            selectedIds.has(t.id),
          );
          if (inSelection.length === 0) {
            outside.push(person.email);
            return;
          }
          team.push({
            id: `psn_${i}`,
            email: person.email,
            fullName: person.fullName,
            shortName: person.shortName,
            role: person.role,
            userId: null,
            isAdmin: false,
            products: [],
            tenants: inSelection,
          });
        });

        const prompt = buildSystemPrompt({
          actor,
          today: "2026-06-01",
          team,
          tenants,
        });

        for (const person of team) {
          expect(prompt).toContain(person.email);
          expect(prompt).toContain(person.fullName);
        }
        for (const tenant of scenario.tenants) {
          if (selectedIds.has(tenant.id)) {
            expect(prompt).toContain(tenant.name);
          } else {
            expect(prompt).not.toContain(tenant.name);
          }
        }
        for (const email of outside) expect(prompt).not.toContain(email);
      }),
      { numRuns: 100 },
    );
  });

  it("baris 'Tim terpilih' memuat nama Tenant dipisah koma", () => {
    const prompt = buildSystemPrompt({
      actor,
      today: "2026-06-01",
      team: [],
      tenants: {
        access: [
          { id: "a", name: "TPS 1" },
          { id: "b", name: "TPS 2" },
          { id: "c", name: "TPS 3" },
        ],
        selected: ["a", "c"],
        memberships: [],
      },
    });
    expect(prompt).toContain("Tim terpilih: TPS 1, TPS 3");
    expect(prompt).not.toContain("TPS 2");
  });
});
