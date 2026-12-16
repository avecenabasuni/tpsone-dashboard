// Pohon struktur organisasi dari `supervisor_id`. Fungsi murni untuk UI.

import type { PersonnelView } from "@shared/types";
import { roleRank } from "../../shared/org";

export type OrgNode = {
  person: PersonnelView;
  reports: OrgNode[];
};

/** Admin di luar jenjang, jadi ditampilkan paling akhir. */
function displayRank(person: PersonnelView): number {
  return person.role === "admin" ? 0 : roleRank(person.role);
}

function byRankThenName(a: PersonnelView, b: PersonnelView): number {
  const byRank = displayRank(b) - displayRank(a);
  if (byRank !== 0) return byRank;
  return a.full_name.localeCompare(b.full_name, "id");
}

/**
 * Susun pohon dari `supervisor_id`. Personnel yang atasannya tidak ada di
 * daftar (tanpa atasan, atau atasannya tidak terlihat) menjadi akar.
 */
export function buildOrgTree(people: PersonnelView[]): OrgNode[] {
  const ids = new Set(people.map((person) => person.id));
  const childrenOf = new Map<string, PersonnelView[]>();
  const roots: PersonnelView[] = [];
  for (const person of people) {
    const supervisorId = person.supervisor_id;
    if (supervisorId && ids.has(supervisorId)) {
      const list = childrenOf.get(supervisorId) ?? [];
      list.push(person);
      childrenOf.set(supervisorId, list);
    } else {
      roots.push(person);
    }
  }
  const visited = new Set<string>();
  const toNode = (person: PersonnelView): OrgNode => {
    visited.add(person.id);
    const reports = (childrenOf.get(person.id) ?? [])
      .filter((child) => !visited.has(child.id))
      .sort(byRankThenName)
      .map(toNode);
    return { person, reports };
  };
  const tree = roots.sort(byRankThenName).map(toNode);
  // Data rusak (siklus atasan) tidak boleh menghilangkan orang dari tampilan.
  for (const person of [...people].sort(byRankThenName)) {
    if (!visited.has(person.id)) tree.push(toNode(person));
  }
  return tree;
}

/** Jumlah semua bawahan (langsung dan tidak langsung) satu simpul. */
export function countDescendants(node: OrgNode): number {
  return node.reports.reduce(
    (total, child) => total + 1 + countDescendants(child),
    0,
  );
}
