// Struktur organisasi: role berjenjang dan jangkauan data (RBAC hierarki).
// Agnostik runtime: dipakai Worker (policy, scope query) dan UI (label, form).
//
// Jenjang dari bawah: staff → spv → manager → gm. `admin` adalah akun
// pengelola aplikasi di luar jenjang: punya semua hak, tidak punya atasan,
// dan tidak terlihat oleh pengguna non-admin.

export const ROLES = ["staff", "spv", "manager", "gm", "admin"] as const;
export type Role = (typeof ROLES)[number];

/** Role yang bisa menjadi bagian rantai atasan–bawahan. */
export const HIERARCHY_ROLES = ["staff", "spv", "manager", "gm"] as const;

export const ROLE_LABELS: Record<Role, string> = {
  staff: "Staff",
  spv: "SPV",
  manager: "Manager",
  gm: "GM",
  admin: "Admin",
};

const ROLE_RANK: Record<Role, number> = {
  staff: 1,
  spv: 2,
  manager: 3,
  gm: 4,
  admin: 5,
};

export function roleRank(role: Role): number {
  return ROLE_RANK[role];
}

/** Role dengan bawahan langsung yang boleh dikelola (SPV ke atas). */
export function isLeaderRole(role: Role): boolean {
  return role === "spv" || role === "manager" || role === "gm";
}

/**
 * Atasan harus non-admin dan berjenjang lebih tinggi dari bawahannya.
 * Admin tidak pernah punya atasan.
 */
export function canSupervise(supervisorRole: Role, subordinateRole: Role) {
  if (supervisorRole === "admin" || subordinateRole === "admin") return false;
  return roleRank(supervisorRole) > roleRank(subordinateRole);
}

/** Satu baris personnel minimal untuk menghitung jangkauan. */
export type OrgNode = {
  id: string;
  supervisorId: string | null;
  role: Role;
};

/**
 * Jangkauan data actor:
 * - `all`: admin, semua data termasuk milik admin;
 * - `non_admin`: GM, semua data milik personnel non-admin;
 * - `ids`: diri sendiri dan seluruh bawahan (langsung maupun tidak langsung).
 */
export type OrgReach =
  | { kind: "all" }
  | { kind: "non_admin"; adminIds: readonly string[] }
  | { kind: "ids"; ids: readonly string[] };

/** Semua bawahan `rootId` (tanpa `rootId`), aman terhadap siklus. */
export function descendantsOf(
  rootId: string,
  nodes: readonly OrgNode[],
): string[] {
  const children = new Map<string, string[]>();
  for (const node of nodes) {
    if (!node.supervisorId) continue;
    const list = children.get(node.supervisorId);
    if (list) list.push(node.id);
    else children.set(node.supervisorId, [node.id]);
  }
  const seen = new Set<string>([rootId]);
  const result: string[] = [];
  const queue = [rootId];
  // `for...of` ikut membaca elemen yang ditambahkan selama iterasi (BFS).
  for (const current of queue) {
    for (const child of children.get(current) ?? []) {
      if (seen.has(child)) continue;
      seen.add(child);
      result.push(child);
      queue.push(child);
    }
  }
  return result;
}

export function computeOrgReach(
  actor: { id: string; role: Role },
  nodes: readonly OrgNode[],
): OrgReach {
  if (actor.role === "admin") return { kind: "all" };
  if (actor.role === "gm") {
    return {
      kind: "non_admin",
      adminIds: nodes.filter((n) => n.role === "admin").map((n) => n.id),
    };
  }
  return { kind: "ids", ids: [actor.id, ...descendantsOf(actor.id, nodes)] };
}

/** Apakah data milik `ownerId` masuk jangkauan. */
export function reachIncludes(reach: OrgReach, ownerId: string): boolean {
  switch (reach.kind) {
    case "all":
      return true;
    case "non_admin":
      return !reach.adminIds.includes(ownerId);
    case "ids":
      return reach.ids.includes(ownerId);
  }
}
