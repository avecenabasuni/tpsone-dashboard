// Aturan target Gmail/Calendar. Fungsi murni: target tidak valid ditolak
// sebelum Google dipanggil.
//
// `team` adalah hasil `loadTeam`: Anggota aktif Tenant di Pilihan_Tenant.
// Staff hanya boleh dirinya sendiri; manager boleh dirinya sendiri dan
// Anggota aktif Tenant terpilih (lewat `policy.ts`). Target lain ditolak
// sebelum Google dipanggil.
import type { Actor, Role } from "../../shared/types";
import { canFilterMailboxBy, canReadCalendarOf } from "../policy";

export type TeamMember = {
  id: string;
  email: string;
  fullName: string;
  shortName: string;
  role: Role;
};

export type ScopeDenied = {
  ok: false;
  code: "forbidden";
  message: string;
};

const SELF_ONLY_MESSAGE =
  "Anda hanya bisa mengakses kalender dan email milik sendiri.";

type Resolved =
  | { kind: "self" }
  | { kind: "member"; member: TeamMember }
  | { kind: "denied"; denied: ScopeDenied };

function resolveTarget(
  actor: Actor,
  personEmail: string | undefined,
  team: TeamMember[],
  allowed: (
    actor: Actor,
    target: { email: string; activeInSelection: boolean },
  ) => boolean,
): Resolved {
  const email = personEmail?.trim().toLowerCase();
  if (!email || email === actor.email.toLowerCase()) return { kind: "self" };

  const member = team.find((m) => m.email.toLowerCase() === email);
  if (!member) {
    return {
      kind: "denied",
      denied: {
        ok: false,
        code: "forbidden",
        message: `Email ${personEmail?.trim()} bukan anggota aktif tim yang dipilih.`,
      },
    };
  }
  // `team` hanya berisi personnel aktif (Anggota aktif Tenant terpilih sejak
  // `loadTeam` difilter per Tenant).
  if (!allowed(actor, { email: member.email, activeInSelection: true })) {
    return {
      kind: "denied",
      denied: { ok: false, code: "forbidden", message: SELF_ONLY_MESSAGE },
    };
  }
  return { kind: "member", member };
}

export function resolveCalendarTarget(
  actor: Actor,
  personEmail: string | undefined,
  team: TeamMember[],
): { ok: true; calendarId: string; fullName: string } | ScopeDenied {
  const resolved = resolveTarget(actor, personEmail, team, canReadCalendarOf);
  if (resolved.kind === "denied") return resolved.denied;
  if (resolved.kind === "self") {
    return { ok: true, calendarId: "primary", fullName: actor.fullName };
  }
  return {
    ok: true,
    calendarId: resolved.member.email.toLowerCase(),
    fullName: resolved.member.fullName,
  };
}

export function resolveMailboxFilter(
  actor: Actor,
  personEmail: string | undefined,
  team: TeamMember[],
): { ok: true; email: string | null } | ScopeDenied {
  const resolved = resolveTarget(actor, personEmail, team, canFilterMailboxBy);
  if (resolved.kind === "denied") return resolved.denied;
  if (resolved.kind === "self") return { ok: true, email: null };
  return { ok: true, email: resolved.member.email.toLowerCase() };
}
