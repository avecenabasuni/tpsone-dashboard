import type { MeResponse, TenantAccessView } from "@shared/types";
import { useState } from "react";

/** Flag izin per Tenant di `me.tenants.access` yang menentukan Tenant boleh dipilih. */
export type CreateFlag = "can_create" | "manage_products";

/**
 * Tenant terpilih tempat actor boleh menambah data: `can_create` (project,
 * aktivitas) atau `manage_products` (produk). Urutan mengikuti Tenant_Akses.
 */
export function creatableTenants(
  me: MeResponse | undefined,
  flag: CreateFlag,
): TenantAccessView[] {
  if (!me) return [];
  const selected = new Set(me.tenants.selected);
  return me.tenants.access.filter((t) => selected.has(t.id) && t[flag]);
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
