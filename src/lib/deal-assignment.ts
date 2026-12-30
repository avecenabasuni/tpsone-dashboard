import type {
  PersonnelView,
  ProductView,
  TenantAccessView,
} from "@shared/types";

/** ID katalog berlaku per tim. Hanya kunci brand dari server yang boleh
 * menyatukan produk lintas tim, bukan kemiripan nama. */
export function dealCatalog(
  teams: TenantAccessView[],
  products: ProductView[],
  selectedIds: readonly string[] = [],
) {
  const eligible = new Set(teams.map((t) => t.id));
  const catalog = products.filter((p) => p.active && eligible.has(p.tenant.id));
  const groups = new Map<string, ProductView[]>();
  for (const product of catalog) {
    const key = product.brand_key
      ? `brand:${product.brand_key}`
      : `id:${product.id}`;
    const group = groups.get(key) ?? [];
    group.push(product);
    groups.set(key, group);
  }
  const choices: ProductView[] = [];
  const byId = new Map<string, Map<string, ProductView>>();
  for (const group of groups.values()) {
    const variants = new Map(group.map((p) => [p.tenant.id, p]));
    // Dua alias di tim yang sama bukan pilihan yang bisa ditukar otomatis.
    if (variants.size !== group.length) {
      for (const p of group) {
        choices.push({ ...p, name: `${p.name} (${p.tenant.name})` });
        byId.set(p.id, new Map([[p.tenant.id, p]]));
      }
    } else {
      const first = group.find((p) => selectedIds.includes(p.id)) ?? group[0];
      if (first) choices.push(first);
      for (const p of group) byId.set(p.id, variants);
    }
  }
  return { choices, byId };
}

export function dealAssignment(
  teams: TenantAccessView[],
  products: ProductView[],
  people: Pick<
    PersonnelView,
    "id" | "full_name" | "memberships" | "active" | "role" | "product_ids"
  >[],
  ownerId: string,
  selectedIds: readonly string[],
  preferredTeam?: string,
) {
  const { choices, byId } = dealCatalog(teams, products, selectedIds);
  const selected = selectedIds.map((id) => byId.get(id));
  const compatible = teams.filter((team) =>
    selected.every((variants) => variants?.has(team.id)),
  );
  const staff = people.flatMap((person) => {
    if (!person.active || person.role !== "staff") return [];
    const memberships = compatible.filter((team) =>
      person.memberships.some((m) => m.active && m.tenant.id === team.id),
    );
    if (!memberships.length) return [];
    // Utamakan penugasan yang sudah ada. Penugasan baru hanya diperlukan
    // bila belum ada tim PIC yang memegang seluruh produk terpilih.
    const assigned = memberships.filter((team) =>
      selected.every((variants) => {
        const product = variants?.get(team.id);
        return product && person.product_ids.includes(product.id);
      }),
    );
    const options = assigned.length ? assigned : memberships;
    return [{ id: person.id, full_name: person.full_name, options }];
  });
  const owner = staff.find((person) => person.id === ownerId);
  const options = owner?.options ?? [];
  const team =
    options.length === 1
      ? options[0]
      : options.find((t) => t.id === preferredTeam);
  const productIds = team
    ? selected.flatMap((variants) => variants?.get(team.id)?.id ?? [])
    : [];
  return { choices, staff, owner, team, options, productIds, compatible };
}
