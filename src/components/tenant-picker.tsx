import { TENANT_DIVISION_LABELS, type TenantDivision } from "@shared/tenant";
import type { MeResponse } from "@shared/types";
import { useQueryClient } from "@tanstack/react-query";
import { useRouter } from "@tanstack/react-router";
import { Check, ChevronsUpDown, Users } from "lucide-react";
import { useState, useSyncExternalStore } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { saveTenantSelection } from "@/lib/me";
import { groupByDivision, teamScope, teamScopeLabel } from "@/lib/team-scope";
import { getSelected, subscribeSelection } from "@/lib/tenant-selection";
import { cn } from "@/lib/utils";

type Preset = { key: string; label: string; ids: string[]; active: boolean };

/**
 * Topbar_Tenant_Picker. Akses satu Tenant: label biasa. Selain itu popover
 * berisi pilihan cepat (semua tim, semua TPS, semua PS) dan daftar tim per
 * divisi: klik nama untuk melihat satu tim, centang untuk menggabungkan.
 * Setiap perubahan langsung disimpan ke server; kalau gagal, pilihan di layar
 * tetap nilai lama dan error tampil sebagai toast.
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

  async function save(next: string[], close: boolean) {
    if (saving) return;
    setSaving(true);
    try {
      await saveTenantSelection(queryClient, next);
      await router.invalidate();
      if (close) setOpen(false);
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Gagal menyimpan pilihan tim.",
      );
    } finally {
      setSaving(false);
    }
  }

  const scope = teamScope(access, selected);
  const groups = groupByDivision(access);
  const selectedSet = new Set(selected);

  const presets: Preset[] = [
    {
      key: "all",
      label: "Semua tim",
      ids: access.map((t) => t.id),
      active: scope.kind === "all",
    },
    // Preset divisi hanya berguna bila ada dua divisi.
    ...(groups.length > 1
      ? groups.map(({ division, teams }) => ({
          key: division,
          label: `Semua ${TENANT_DIVISION_LABELS[division]}`,
          ids: teams.map((t) => t.id),
          active: scope.kind === "division" && scope.division === division,
        }))
      : []),
  ];

  const toggle = (id: string) => {
    if (selectedSet.has(id)) {
      // Centang terakhir tidak bisa dimatikan.
      if (selected.length <= 1) return;
      void save(
        selected.filter((item) => item !== id),
        false,
      );
    } else {
      void save(
        access
          .filter((t) => t.id === id || selectedSet.has(t.id))
          .map((t) => t.id),
        false,
      );
    }
  };

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          type="button"
          variant="outline"
          aria-label={`Pilih tim, saat ini ${teamScopeLabel(scope)}`}
          // Layar sempit: tanpa ikon supaya deretan tombol topbar muat di 390px.
          className="min-w-0 max-w-32 justify-between gap-2 px-3 sm:max-w-52 sm:px-4"
        >
          <Users className="hidden sm:block" />
          <span className="truncate">{teamScopeLabel(scope)}</span>
          <ChevronsUpDown className="hidden size-4 shrink-0 opacity-50 sm:block" />
        </Button>
      </PopoverTrigger>
      <PopoverContent className="w-72 p-2" align="end">
        <fieldset
          className={cn(
            "grid min-w-0 gap-1 rounded-xl bg-raised p-1",
            presets.length === 3 ? "grid-cols-3" : "grid-cols-1",
          )}
        >
          <legend className="sr-only">Pilihan cepat</legend>
          {presets.map((preset) => (
            <button
              key={preset.key}
              type="button"
              disabled={saving}
              aria-pressed={preset.active}
              onClick={() => void save(preset.ids, true)}
              className={cn(
                "h-8 rounded-lg px-2 font-medium text-xs transition-colors duration-150 ease-enterprise focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50",
                preset.active
                  ? "bg-primary text-primary-foreground"
                  : "text-muted-foreground hover:bg-card hover:text-foreground",
              )}
            >
              {preset.label}
            </button>
          ))}
        </fieldset>

        <div className="mt-2 flex max-h-80 flex-col gap-2 overflow-y-auto">
          {groups.map(({ division, teams }) => (
            <TeamGroup
              key={division}
              division={division}
              teams={teams}
              selectedSet={selectedSet}
              singleId={scope.kind === "single" ? scope.team.id : null}
              lastOne={selected.length <= 1}
              saving={saving}
              onOnly={(id) => void save([id], true)}
              onToggle={toggle}
            />
          ))}
        </div>
        <p className="border-t px-2 pt-2 text-muted-foreground text-xs leading-relaxed">
          Klik nama untuk melihat satu tim, centang untuk menggabungkan.
        </p>
      </PopoverContent>
    </Popover>
  );
}

function TeamGroup({
  division,
  teams,
  selectedSet,
  singleId,
  lastOne,
  saving,
  onOnly,
  onToggle,
}: {
  division: TenantDivision;
  teams: { id: string; name: string }[];
  selectedSet: ReadonlySet<string>;
  singleId: string | null;
  lastOne: boolean;
  saving: boolean;
  onOnly: (id: string) => void;
  onToggle: (id: string) => void;
}) {
  return (
    <fieldset className="min-w-0">
      <legend className="px-2 pb-1 font-medium text-[11px] text-muted-foreground uppercase tracking-[0.14em]">
        {TENANT_DIVISION_LABELS[division]}
      </legend>
      <ul className="flex flex-col">
        {teams.map((team) => {
          const checked = selectedSet.has(team.id);
          return (
            <li
              key={team.id}
              className="flex items-center gap-1 rounded-lg pl-2 transition-colors duration-150 ease-enterprise hover:bg-raised"
            >
              <Checkbox
                checked={checked}
                disabled={saving || (checked && lastOne)}
                onCheckedChange={() => onToggle(team.id)}
                aria-label={
                  checked
                    ? `Keluarkan ${team.name} dari gabungan`
                    : `Gabungkan ${team.name}`
                }
              />
              <button
                type="button"
                disabled={saving}
                onClick={() => onOnly(team.id)}
                aria-label={`Lihat ${team.name} saja`}
                className="flex h-9 min-w-0 flex-1 items-center justify-between gap-2 rounded-lg px-2 text-left text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
              >
                <span className="truncate">{team.name}</span>
                {singleId === team.id ? (
                  <Check className="size-4 shrink-0" aria-hidden="true" />
                ) : null}
              </button>
            </li>
          );
        })}
      </ul>
    </fieldset>
  );
}
