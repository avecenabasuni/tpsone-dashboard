import { describe, expect, it } from "vitest";
import type { Role } from "../../shared/org";
import type { Actor, OrgScope } from "../../shared/types";
import {
  resolveCalendarTarget,
  resolveMailboxTarget,
  type TeamMember,
} from "../../worker/google/scope";

function actor(role: Role): Actor {
  return {
    personnelId: "psn_me",
    userId: "usr_me",
    email: "Rizki@berca.co.id",
    fullName: "Rizki Saya",
    shortName: "Rizki",
    role,
    isAdmin: role === "admin",
  };
}

/** Actor tanpa bawahan. */
const solo: OrgScope = {
  reach: { kind: "ids", ids: ["psn_me"] },
  subordinateIds: [],
};
/** Atasan Virgo dan akun admin (data tidak valid: admin tetap tidak boleh dibaca). */
const lead: OrgScope = {
  reach: { kind: "ids", ids: ["psn_me", "psn_virgo", "psn_admin"] },
  subordinateIds: ["psn_virgo", "psn_admin"],
};

const team: TeamMember[] = [
  {
    id: "psn_me",
    email: "rizki@berca.co.id",
    fullName: "Rizki Saya",
    shortName: "Rizki",
    role: "staff",
    userId: "usr_me",
    isAdmin: false,
  },
  {
    id: "psn_virgo",
    email: "Sandika.Virgo@berca.co.id",
    fullName: "Sandika Virgo",
    shortName: "Virgo",
    role: "staff",
    userId: "usr_virgo",
    isAdmin: false,
  },
  {
    id: "psn_boss",
    email: "boss@berca.co.id",
    fullName: "Boss Lain",
    shortName: "Boss",
    role: "manager",
    userId: "usr_boss",
    isAdmin: false,
  },
  {
    id: "psn_admin",
    email: "admin@berca.co.id",
    fullName: "Admin Aplikasi",
    shortName: "Admin",
    role: "admin",
    userId: "usr_admin",
    isAdmin: true,
  },
];

const SUBORDINATE_ONLY =
  "Anda hanya bisa membaca email dan kalender bawahan Anda di tim yang dipilih.";

describe("resolveCalendarTarget", () => {
  it("tanpa person_email atau email sendiri → primary", () => {
    expect(
      resolveCalendarTarget(actor("staff"), solo, undefined, team),
    ).toEqual({
      ok: true,
      calendarId: "primary",
      fullName: "Rizki Saya",
      owner: null,
    });
    expect(
      resolveCalendarTarget(actor("staff"), solo, "RIZKI@berca.co.id", team),
    ).toMatchObject({ ok: true, calendarId: "primary" });
  });

  it("staff menargetkan orang lain ditolak", () => {
    const result = resolveCalendarTarget(
      actor("staff"),
      solo,
      "sandika.virgo@berca.co.id",
      team,
    );
    expect(result).toEqual({
      ok: false,
      code: "forbidden",
      message: "Anda hanya bisa mengakses kalender dan email milik sendiri.",
    });
  });

  it("admin tanpa bawahan tetap ditolak untuk orang lain", () => {
    expect(
      resolveCalendarTarget(
        actor("admin"),
        solo,
        "sandika.virgo@berca.co.id",
        team,
      ),
    ).toMatchObject({ ok: false, code: "forbidden" });
  });

  it("atasan boleh bawahannya; email dinormalisasi lowercase", () => {
    expect(
      resolveCalendarTarget(
        actor("manager"),
        lead,
        "Sandika.VIRGO@berca.co.id",
        team,
      ),
    ).toEqual({
      ok: true,
      calendarId: "primary",
      fullName: "Sandika Virgo",
      owner: team[1],
    });
  });

  it("manager menargetkan email asing atau nonaktif (tidak di team) ditolak", () => {
    expect(
      resolveCalendarTarget(actor("manager"), lead, "orang@gmail.com", team),
    ).toEqual({
      ok: false,
      code: "forbidden",
      message: "Email orang@gmail.com bukan anggota aktif tim yang dipilih.",
    });
  });

  it("atasan menargetkan orang di luar bawahannya ditolak", () => {
    expect(
      resolveCalendarTarget(actor("manager"), lead, "boss@berca.co.id", team),
    ).toEqual({ ok: false, code: "forbidden", message: SUBORDINATE_ONLY });
  });

  it("akun admin tidak bisa dibaca walaupun tercatat sebagai bawahan", () => {
    expect(
      resolveCalendarTarget(actor("manager"), lead, "admin@berca.co.id", team),
    ).toEqual({ ok: false, code: "forbidden", message: SUBORDINATE_ONLY });
  });
});

describe("resolveMailboxTarget", () => {
  it("diri sendiri → owner null", () => {
    expect(resolveMailboxTarget(actor("staff"), solo, undefined, team)).toEqual(
      {
        ok: true,
        owner: null,
      },
    );
  });

  it("staff menargetkan orang lain ditolak", () => {
    expect(
      resolveMailboxTarget(
        actor("admin"),
        solo,
        "sandika.virgo@berca.co.id",
        team,
      ),
    ).toMatchObject({ ok: false, code: "forbidden" });
  });

  it("atasan → owner = bawahan (email beda huruf tetap cocok)", () => {
    expect(
      resolveMailboxTarget(
        actor("manager"),
        lead,
        "SANDIKA.virgo@berca.co.id",
        team,
      ),
    ).toEqual({ ok: true, owner: team[1] });
  });

  it("manager → email asing ditolak", () => {
    expect(
      resolveMailboxTarget(actor("manager"), lead, "x@y.com", team),
    ).toMatchObject({ ok: false, code: "forbidden" });
  });

  it("manager menargetkan manager lain ditolak", () => {
    expect(
      resolveMailboxTarget(actor("manager"), lead, "boss@berca.co.id", team),
    ).toMatchObject({ ok: false, code: "forbidden" });
  });
});
