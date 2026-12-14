import { describe, expect, it } from "vitest";
import type { Actor, Role } from "../../shared/types";
import {
  resolveCalendarTarget,
  resolveMailboxTarget,
  type TeamMember,
} from "../../worker/google/scope";

function actor(role: Role, isAdmin = false): Actor {
  return {
    personnelId: "psn_me",
    userId: "usr_me",
    email: "Rizki@berca.co.id",
    fullName: "Rizki Saya",
    shortName: "Rizki",
    role,
    isAdmin,
  };
}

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
    fullName: "Admin Staff",
    shortName: "Admin",
    role: "staff",
    userId: "usr_admin",
    isAdmin: true,
  },
];

const STAFF_ONLY =
  "Manager hanya bisa membaca email dan kalender staff di tim yang dipilih.";

describe("resolveCalendarTarget", () => {
  it("tanpa person_email atau email sendiri → primary", () => {
    expect(resolveCalendarTarget(actor("staff"), undefined, team)).toEqual({
      ok: true,
      calendarId: "primary",
      fullName: "Rizki Saya",
      owner: null,
    });
    expect(
      resolveCalendarTarget(actor("staff"), "RIZKI@berca.co.id", team),
    ).toMatchObject({ ok: true, calendarId: "primary" });
  });

  it("staff menargetkan orang lain ditolak", () => {
    const result = resolveCalendarTarget(
      actor("staff"),
      "sandika.virgo@berca.co.id",
      team,
    );
    expect(result).toEqual({
      ok: false,
      code: "forbidden",
      message: "Anda hanya bisa mengakses kalender dan email milik sendiri.",
    });
  });

  it("staff dengan isAdmin tetap ditolak untuk orang lain", () => {
    expect(
      resolveCalendarTarget(
        actor("staff", true),
        "sandika.virgo@berca.co.id",
        team,
      ),
    ).toMatchObject({ ok: false, code: "forbidden" });
  });

  it("manager boleh personnel aktif; email dinormalisasi lowercase", () => {
    expect(
      resolveCalendarTarget(
        actor("manager"),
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
      resolveCalendarTarget(actor("manager"), "orang@gmail.com", team),
    ).toEqual({
      ok: false,
      code: "forbidden",
      message: "Email orang@gmail.com bukan anggota aktif tim yang dipilih.",
    });
  });

  it("manager menargetkan manager lain ditolak", () => {
    expect(
      resolveCalendarTarget(actor("manager"), "boss@berca.co.id", team),
    ).toEqual({ ok: false, code: "forbidden", message: STAFF_ONLY });
  });

  it("manager menargetkan staff Admin_Global ditolak", () => {
    expect(
      resolveCalendarTarget(actor("manager"), "admin@berca.co.id", team),
    ).toEqual({ ok: false, code: "forbidden", message: STAFF_ONLY });
  });
});

describe("resolveMailboxTarget", () => {
  it("diri sendiri → owner null", () => {
    expect(resolveMailboxTarget(actor("staff"), undefined, team)).toEqual({
      ok: true,
      owner: null,
    });
  });

  it("staff menargetkan orang lain ditolak", () => {
    expect(
      resolveMailboxTarget(
        actor("staff", true),
        "sandika.virgo@berca.co.id",
        team,
      ),
    ).toMatchObject({ ok: false, code: "forbidden" });
  });

  it("manager → owner = anggota aktif (email beda huruf tetap cocok)", () => {
    expect(
      resolveMailboxTarget(actor("manager"), "SANDIKA.virgo@berca.co.id", team),
    ).toEqual({ ok: true, owner: team[1] });
  });

  it("manager → email asing ditolak", () => {
    expect(
      resolveMailboxTarget(actor("manager"), "x@y.com", team),
    ).toMatchObject({ ok: false, code: "forbidden" });
  });

  it("manager menargetkan manager lain ditolak", () => {
    expect(
      resolveMailboxTarget(actor("manager"), "boss@berca.co.id", team),
    ).toMatchObject({ ok: false, code: "forbidden" });
  });
});
