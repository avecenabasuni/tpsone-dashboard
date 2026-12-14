// Aturan target Gmail/Calendar. Fungsi murni: target tidak valid ditolak
// sebelum Google dipanggil.
//
// `team` adalah hasil `loadTeam`: Anggota aktif Tenant di Pilihan_Tenant.
// Staff hanya boleh dirinya sendiri; manager boleh dirinya sendiri dan
// Anggota aktif Tenant terpilih (lewat `policy.ts`). Target lain ditolak
// sebelum Google dipanggil.
//
// Manager membaca mailbox dan kalender `primary` anggota memakai token Google
// milik anggota itu (design.md keputusan #6), jadi hasil resolve menyebut
// `owner` (anggota pemilik data) atau `null` untuk data actor sendiri.
import type { Actor, Role } from "../../shared/types";
import { canFilterMailboxBy, canReadCalendarOf } from "../policy";

export type TeamMember = {
  id: string;
  email: string;
  fullName: string;
  shortName: string;
  role: Role;
  /** Id user Better Auth (`personnel.user_id`); null = belum pernah login. */
  userId: string | null;
  /** Admin_Global (`personnel.is_admin`). */
  isAdmin: boolean;
};

export type ScopeDenied = {
  ok: false;
  code: "forbidden";
  message: string;
};

const SELF_ONLY_MESSAGE =
  "Anda hanya bisa mengakses kalender dan email milik sendiri.";
const STAFF_ONLY_MESSAGE =
  "Manager hanya bisa membaca email dan kalender staff di tim yang dipilih.";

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
    target: {
      email: string;
      activeInSelection: boolean;
      role: Role;
      isAdmin: boolean;
    },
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
  if (
    !allowed(actor, {
      email: member.email,
      activeInSelection: true,
      role: member.role,
      isAdmin: member.isAdmin,
    })
  ) {
    return {
      kind: "denied",
      denied: {
        ok: false,
        code: "forbidden",
        message:
          actor.role === "manager" ? STAFF_ONLY_MESSAGE : SELF_ONLY_MESSAGE,
      },
    };
  }
  return { kind: "member", member };
}

export function resolveCalendarTarget(
  actor: Actor,
  personEmail: string | undefined,
  team: TeamMember[],
):
  | {
      ok: true;
      calendarId: "primary";
      fullName: string;
      owner: TeamMember | null;
    }
  | ScopeDenied {
  const resolved = resolveTarget(actor, personEmail, team, canReadCalendarOf);
  if (resolved.kind === "denied") return resolved.denied;
  if (resolved.kind === "self") {
    return {
      ok: true,
      calendarId: "primary",
      fullName: actor.fullName,
      owner: null,
    };
  }
  return {
    ok: true,
    calendarId: "primary",
    fullName: resolved.member.fullName,
    owner: resolved.member,
  };
}

/** `owner: null` = mailbox actor sendiri; `owner: member` = mailbox anggota itu. */
export function resolveMailboxTarget(
  actor: Actor,
  personEmail: string | undefined,
  team: TeamMember[],
): { ok: true; owner: TeamMember | null } | ScopeDenied {
  const resolved = resolveTarget(actor, personEmail, team, canFilterMailboxBy);
  if (resolved.kind === "denied") return resolved.denied;
  if (resolved.kind === "self") return { ok: true, owner: null };
  return { ok: true, owner: resolved.member };
}
