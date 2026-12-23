import type { PersonnelProduct, PersonnelView } from "@shared/types";
import { useQuery } from "@tanstack/react-query";
import { productsQueryOptions } from "@/lib/master-data";

/**
 * Produk aktif tim deal, dipisah antara yang sudah dipegang pemilik dan yang
 * belum. Yang belum dipegang ditambahkan server saat deal disimpan.
 */
export function useDealProducts(
  tenantId: string | undefined,
  owner: PersonnelView | undefined,
) {
  const query = useQuery(productsQueryOptions(true));
  const team: PersonnelProduct[] = (query.data ?? []).filter(
    (product) => product.tenant.id === tenantId,
  );
  const heldIds = new Set(owner?.products.map((product) => product.id));
  return {
    query,
    team,
    mine: team.filter((product) => heldIds.has(product.id)),
    others: team.filter((product) => !heldIds.has(product.id)),
  };
}
