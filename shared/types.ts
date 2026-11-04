// Tipe bersama browser dan Worker. Agnostik runtime: hanya tipe.

export type Role = "staff" | "manager";

/**
 * Identitas pengguna yang sedang bertindak, dibentuk server dari session
 * Better Auth dan baris `personnel`. Input klien atau AI tidak pernah
 * menentukan actor.
 */
export type Actor = {
  personnelId: string;
  userId: string;
  email: string;
  fullName: string;
  shortName: string;
  role: Role;
  isAdmin: boolean;
};

/** Flag izin untuk UI, dihitung server dari `worker/policy.ts`. */
export type Permissions = {
  manageUsers: boolean;
  manageSettings: boolean;
};

/** Respons `GET /api/me`. */
export type MeResponse = {
  actor: Pick<
    Actor,
    "personnelId" | "email" | "fullName" | "shortName" | "role" | "isAdmin"
  >;
  permissions: Permissions;
};
