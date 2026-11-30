import { useSyncExternalStore } from "react";
import { getSelected, subscribeSelection } from "@/lib/tenant-selection";

/** True saat Pilihan_Tenant berisi lebih dari satu Tenant (kolom Tim tampil). */
export function useMultiTenant(): boolean {
  const selected = useSyncExternalStore(
    subscribeSelection,
    getSelected,
    getSelected,
  );
  return selected.length > 1;
}
