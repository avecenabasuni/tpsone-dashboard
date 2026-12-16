import type { MeResponse } from "@shared/types";
import { useQueryClient } from "@tanstack/react-query";
import { useRouter } from "@tanstack/react-router";
import { ChevronsUpDown, Users } from "lucide-react";
import { useState, useSyncExternalStore } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Command,
  CommandEmpty,
  CommandItem,
  CommandList,
  CommandSeparator,
} from "@/components/ui/command";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { saveTenantSelection } from "@/lib/me";
import { getSelected, subscribeSelection } from "@/lib/tenant-selection";

/** Teks tombol: nama tunggal, "N tim", atau "Semua tim" (Req 9.1). */
export function selectionLabel(
  access: { id: string; name: string }[],
  selected: readonly string[],
): string {
  if (selected.length === 1) {
    return access.find((t) => t.id === selected[0])?.name ?? "1 tim";
  }
  if (selected.length >= access.length) return "Semua tim";
  return `${selected.length} tim`;
}

/**
 * Topbar_Tenant_Picker. Akses satu Tenant: label biasa. Selain itu tombol yang
 * membuka daftar centang. Setiap perubahan langsung disimpan ke server; kalau
 * gagal, pilihan di layar tetap nilai lama dan error tampil sebagai toast.
 */
export function TenantPicker({ tenants }: { tenants: MeResponse["tenants"] }) {
  const queryClient = useQueryClient();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const selected = useSyncExternalStore(
    subscribeSelection,
    getSelected,
    getSelected,
  );
  const { access } = tenants;

  if (access.length <= 1) {
    const name = access[0]?.name;
    return name ? (
      <span
        className="inline-flex h-10 max-w-40 items-center truncate rounded-full bg-raised px-4 font-medium text-sm"
        title={name}
      >
        {name}
      </span>
    ) : null;
  }

  async function save(next: string[]) {
    if (saving) return;
    setSaving(true);
    try {
      await saveTenantSelection(queryClient, next);
      await router.invalidate();
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Gagal menyimpan pilihan tim.",
      );
    } finally {
      setSaving(false);
    }
  }

  const selectedSet = new Set(selected);
  const allSelected = access.every((t) => selectedSet.has(t.id));

  const toggle = (id: string) => {
    if (selectedSet.has(id)) {
      // Checkbox terakhir tidak bisa dimatikan.
      if (selected.length <= 1) return;
      void save(selected.filter((item) => item !== id));
    } else {
      void save(
        access
          .filter((t) => t.id === id || selectedSet.has(t.id))
          .map((t) => t.id),
      );
    }
  };

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          type="button"
          variant="outline"
          role="combobox"
          aria-expanded={open}
          aria-label="Pilih tim"
          className="max-w-52 justify-between gap-2"
        >
          <Users />
          <span className="truncate">{selectionLabel(access, selected)}</span>
          <ChevronsUpDown className="size-4 shrink-0 opacity-50" />
        </Button>
      </PopoverTrigger>
      <PopoverContent className="w-56 p-0" align="end">
        <Command>
          <CommandList>
            <CommandEmpty>Tim tidak ditemukan.</CommandEmpty>
            <CommandItem
              value="__semua_tim__"
              disabled={saving}
              onSelect={() => void save(access.map((t) => t.id))}
            >
              <Checkbox
                checked={allSelected}
                tabIndex={-1}
                aria-hidden
                className="pointer-events-none"
              />
              Semua tim
            </CommandItem>
            <CommandSeparator />
            {access.map((tenant) => {
              const checked = selectedSet.has(tenant.id);
              return (
                <CommandItem
                  key={tenant.id}
                  value={tenant.id}
                  keywords={[tenant.name]}
                  disabled={saving || (checked && selected.length <= 1)}
                  onSelect={() => toggle(tenant.id)}
                >
                  <Checkbox
                    checked={checked}
                    tabIndex={-1}
                    aria-hidden
                    className="pointer-events-none"
                  />
                  <span className="truncate">{tenant.name}</span>
                </CommandItem>
              );
            })}
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
}
