import fc from "fast-check";
import { describe, expect, it, vi } from "vitest";
import type { Actor, OrgScope } from "../../shared/types";
import {
  resolveCalendarTarget,
  resolveMailboxTarget,
  type TeamMember,
} from "../../worker/google/scope";

const ACTOR_EMAIL = "Actor.Self@berca.co.id";

function makeActor(role: "staff" | "manager"): Actor {
  return {
    personnelId: "psn_actor",
    userId: "usr_actor",
    email: ACTOR_EMAIL,
    fullName: "Actor Uji",
    shortName: "Uji",
    role,
    isAdmin: false,
  };
}

function orgWith(subordinateIds: string[]): OrgScope {
  return {
    reach: { kind: "ids", ids: ["psn_actor", ...subordinateIds] },
    subordinateIds,
  };
}

type TargetKind = "empty" | "self" | "selected" | "other_tenant" | "foreign";

describe("target Google per Tenant terpilih", () => {
  // Feature: multi-tenant, Property 16: Target Google dibatasi Anggota aktif Tenant terpilih
  it("diizinkan jika dan hanya jika target = actor, atau bawahan yang Anggota aktif Tenant terpilih; Google tidak dipanggil untuk target ditolak", () => {
    fc.assert(
      fc.property(
        fc.boolean(),
        fc.integer({ min: 0, max: 5 }),
        fc.integer({ min: 0, max: 5 }),
        fc.constantFrom<TargetKind>(
          "empty",
          "self",
          "selected",
          "other_tenant",
          "foreign",
        ),
        fc.integer({ min: 0, max: 5 }),
        fc.boolean(),
        (isLead, selectedCount, otherCount, kind, pick, upper) => {
          const member = (prefix: string, i: number): TeamMember => ({
            id: `psn_${prefix}${i}`,
            email: `${prefix}${i}@berca.co.id`,
            fullName: `${prefix} ${i}`,
            shortName: `${prefix}${i}`,
            role: "staff",
            userId: `usr_${prefix}${i}`,
            isAdmin: false,
          });
          // `loadTeam` hanya mengembalikan Anggota aktif Tenant terpilih
          // (tanpa personnel Tenant lain).
          const team = Array.from({ length: selectedCount }, (_, i) =>
            member("sel", i),
          );
          const others = Array.from({ length: otherCount }, (_, i) =>
            member("oth", i),
          );

          let target: string | undefined;
          let allowedExpected: boolean;
          if (kind === "empty") {
            target = undefined;
            allowedExpected = true;
          } else if (kind === "self") {
            target = upper ? ACTOR_EMAIL.toUpperCase() : ACTOR_EMAIL;
            allowedExpected = true;
          } else if (kind === "selected" && team.length > 0) {
            const email = team[pick % team.length]?.email ?? "";
            target = upper ? email.toUpperCase() : email;
            allowedExpected = isLead;
          } else if (kind === "other_tenant" && others.length > 0) {
            target = others[pick % others.length]?.email;
            allowedExpected = false;
          } else {
            target = `asing${pick}@gmail.com`;
            allowedExpected = false;
          }

          const fetchSpy = vi.fn();
          const actor = makeActor(isLead ? "manager" : "staff");
          // Atasan membawahi semua orang, termasuk personnel Tenant lain:
          // yang tidak ada di `team` tetap ditolak.
          const org = orgWith(
            isLead ? [...team, ...others].map((person) => person.id) : [],
          );
          const calendar = resolveCalendarTarget(actor, org, target, team);
          const mailbox = resolveMailboxTarget(actor, org, target, team);
          if (calendar.ok) fetchSpy();
          if (mailbox.ok) fetchSpy();

          expect(calendar.ok).toBe(allowedExpected);
          expect(mailbox.ok).toBe(allowedExpected);
          if (!allowedExpected) {
            // Ditolak: tidak ada langkah berikutnya yang memanggil Google.
            expect(fetchSpy).not.toHaveBeenCalled();
            expect(calendar).toMatchObject({ ok: false, code: "forbidden" });
            expect(mailbox).toMatchObject({ ok: false, code: "forbidden" });
          }
        },
      ),
      { numRuns: 100 },
    );
  });

  it("personnel Tenant lain ditolak dengan pesan tim terpilih", () => {
    const manager = makeActor("manager");
    expect(
      resolveCalendarTarget(
        manager,
        orgWith(["psn_b"]),
        "b.staff@berca.co.id",
        [],
      ),
    ).toEqual({
      ok: false,
      code: "forbidden",
      message:
        "Email b.staff@berca.co.id bukan anggota aktif tim yang dipilih.",
    });
  });
});
