// Profil actor untuk UI: identitas + flag izin.
//
// Flag izin berasal dari `worker/policy.ts` (bukan pengecekan role ad hoc).
// UI hanya memakainya untuk menyembunyikan menu atau tombol; penegakan tetap
// di service.
import type { Actor, MeResponse } from "../../shared/types";
import {
  canManageDivisions,
  canManageProducts,
  canManageSettings,
  canManageUsers,
} from "../policy";

export function buildMe(actor: Actor): MeResponse {
  return {
    actor: {
      personnelId: actor.personnelId,
      email: actor.email,
      fullName: actor.fullName,
      shortName: actor.shortName,
      role: actor.role,
      isAdmin: actor.isAdmin,
    },
    permissions: {
      manageUsers: canManageUsers(actor),
      manageSettings: canManageSettings(actor),
      manageProducts: canManageProducts(actor),
      manageDivisions: canManageDivisions(actor),
    },
  };
}
