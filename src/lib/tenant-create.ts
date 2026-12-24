import { holdsDeals } from "@shared/tenant";
import type { MeResponse, TenantAccessView } from "@shared/types";
import { useState } from "react";

/**
 * Yang akan ditambahkan: `deals` hanya di tim yang memegang deal (bukan
 * Marketing), sisanya flag izin per Tenant di `me.tenants.access`.
 */
export type CreateFlag = "deals" | "can_create" | "manage_products";

/**
 * Tenant terpilih tempat actor boleh menambah data: `deals` (project),
 * `can_create` (aktivitas), atau `manage_products` (produk). Urutan mengikuti
 * Tenant_Akses.
 */
export function creatableTenants(
  me: MeResponse | undefined,
  flag: CreateFlag,
): TenantAccessView[] {
  if (!me) return [];
  const selected = new Set(me.tenants.selected);
  return me.tenants.access.filter(
    (t) =>
      selected.has(t.id) &&
      (flag === "deals" ? t.can_create && holdsDeals(t.division) : t[flag]),
  );
}

/**
 * Nilai Field_Tenant untuk form tambah. Default = Tenant pertama yang memenuhi
 * izin. `visible` hanya saat Pilihan_Tenant > 1 (Req 7.2). `tenantId` null jika
 * tidak ada Tenant yang memenuhi izin (tombol tambah disembunyikan).
 */
export function useTenantField(me: MeResponse | undefined, flag: CreateFlag) {
  const options = creatableTenants(me, flag);
  const [chosen, setChosen] = useState<string | null>(null);
  const tenantId = options.some((t) => t.id === chosen)
    ? chosen
    : (options[0]?.id ?? null);
  return {
    options,
    tenantId,
    setTenantId: setChosen,
    visible: (me?.tenants.selected.length ?? 0) > 1 && options.length > 0,
    canAdd: options.length > 0,
  };
}
