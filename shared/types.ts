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
  role: Role;
  isAdmin: boolean;
};
