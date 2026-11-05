import { describe, expect, it } from "vitest";
import type { Actor, Role } from "../../shared/types";
import {
  resolveCalendarTarget,
  resolveMailboxFilter,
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
  },
  {
    id: "psn_virgo",
    email: "Sandika.Virgo@berca.co.id",
    fullName: "Sandika Virgo",
    shortName: "Virgo",
    role: "staff",
  },
];

describe("resolveCalendarTarget", () => {
  it("tanpa person_email atau email sendiri → primary", () => {
    expect(resolveCalendarTarget(actor("staff"), undefined, team)).toEqual({
      ok: true,
      calendarId: "primary",
      fullName: "Rizki Saya",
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
      calendarId: "sandika.virgo@berca.co.id",
      fullName: "Sandika Virgo",
    });
  });

  it("manager menargetkan email asing atau nonaktif (tidak di team) ditolak", () => {
    expect(
      resolveCalendarTarget(actor("manager"), "orang@gmail.com", team),
    ).toEqual({
      ok: false,
      code: "forbidden",
      message: "Email orang@gmail.com bukan personnel aktif yang terdaftar.",
    });
  });
});

describe("resolveMailboxFilter", () => {
  it("diri sendiri → filter null", () => {
    expect(resolveMailboxFilter(actor("staff"), undefined, team)).toEqual({
      ok: true,
      email: null,
    });
  });

  it("staff menargetkan orang lain ditolak", () => {
    expect(
      resolveMailboxFilter(
        actor("staff", true),
        "sandika.virgo@berca.co.id",
        team,
      ),
    ).toMatchObject({ ok: false, code: "forbidden" });
  });

  it("manager → email personnel aktif lowercase", () => {
    expect(
      resolveMailboxFilter(actor("manager"), "SANDIKA.virgo@berca.co.id", team),
    ).toEqual({ ok: true, email: "sandika.virgo@berca.co.id" });
  });

  it("manager → email asing ditolak", () => {
    expect(
      resolveMailboxFilter(actor("manager"), "x@y.com", team),
    ).toMatchObject({ ok: false, code: "forbidden" });
  });
});
