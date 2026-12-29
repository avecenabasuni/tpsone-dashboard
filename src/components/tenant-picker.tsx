import { TENANT_DIVISION_LABELS, type TeamDivision } from "@shared/tenant";
import type { MeResponse } from "@shared/types";
import { useQueryClient } from "@tanstack/react-query";
import { useRouter } from "@tanstack/react-router";
import { ChevronDown, ChevronsUpDown, Layers2 } from "lucide-react";
import { useState, useSyncExternalStore } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { saveTenantSelection } from "@/lib/me";
import { groupByDivision, teamScope, teamScopeLabel } from "@/lib/team-scope";
import { getSelected, subscribeSelection } from "@/lib/tenant-selection";
import { cn } from "@/lib/utils";

type Preset = { key: string; label: string; ids: string[]; active: boolean };

/** Isi pemilih lingkup: ikon, keterangan kecil (>= lg) dan nama lingkup. */
function ScopeLabel({ label, picker }: { label: string; picker: boolean }) {
  return (
    <>
      <Layers2
        className="hidden text-foreground md:@lg/topbar:block"
        aria-hidden="true"
      />
      <span className="flex min-w-0 flex-col items-start text-left leading-tight">
        <span className="hidden text-xs text-muted-foreground md:@3xl/topbar:block">
          Lingkup Data
        </span>
        <span className="max-w-full truncate font-medium text-sm md:text-xs md:@lg/topbar:text-sm">
          {label}
        </span>
      </span>
      {picker ? (
        <>
          <ChevronDown
            className="size-3.5 text-muted-foreground md:hidden"
            aria-hidden="true"
          />
          <ChevronsUpDown
            className="hidden size-4 shrink-0 text-foreground md:@lg/topbar:block"
            aria-hidden="true"
          />
        </>
      ) : null}
    </>
  );
}

/**
 * Topbar_Tenant_Picker, menampilkan lingkup data. Akses satu Tenant: label biasa. Selain itu popover
 * berisi pilihan cepat (semua tim, semua TPS, semua PS) dan daftar tim per
 * divisi: centang untuk menggabungkan atau pilih satu tim saja.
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
        className="inline-flex h-10 min-w-0 max-w-52 items-center gap-2 rounded-lg px-1 md:max-w-32 md:bg-raised md:@lg/topbar:max-w-52 md:@lg/topbar:px-4"
        title={name}
      >
        <ScopeLabel label={name} picker={false} />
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
      <Tooltip>
        <TooltipTrigger asChild>
          <PopoverTrigger asChild>
            <Button
              type="button"
              variant="outline"
              aria-label={`Pilih lingkup data tim, saat ini ${teamScopeLabel(scope)}`}
              className="min-w-0 max-w-52 shrink justify-between gap-1.5 has-[>svg]:px-1 max-md:h-[44px] max-md:border-0 max-md:bg-transparent max-md:active:bg-raised max-md:aria-expanded:bg-raised md:max-w-28 md:gap-2 md:@lg/topbar:max-w-52 md:@lg/topbar:has-[>svg]:px-3.5 md:@3xl/topbar:max-w-60"
            >
              <ScopeLabel label={teamScopeLabel(scope)} picker />
            </Button>
          </PopoverTrigger>
        </TooltipTrigger>
        <TooltipContent>Ganti lingkup data tim</TooltipContent>
      </Tooltip>
      <PopoverContent
        aria-label="Pilih lingkup data tim"
        className="max-h-[var(--radix-popover-content-available-height)] w-72 overflow-y-auto overscroll-contain p-2"
        align="end"
        collisionPadding={8}
      >
        <fieldset
          className={cn(
            "grid min-w-0 gap-1 rounded-xl bg-raised p-1",
            presets.length > 1 ? "grid-cols-2" : "grid-cols-1",
          )}
        >
          <legend className="sr-only">Pilihan Cepat</legend>
          {presets.map((preset) => (
            <button
              key={preset.key}
              type="button"
              disabled={saving}
              aria-pressed={preset.active}
              onClick={() => void save(preset.ids, true)}
              className={cn(
                "min-h-11 rounded-lg px-2 font-medium text-xs transition-colors duration-150 ease-enterprise focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50",
                preset.active
                  ? "bg-brand-gradient text-white"
                  : "text-muted-foreground hover:bg-card hover:text-foreground",
              )}
            >
              {preset.label}
            </button>
          ))}
        </fieldset>

        <p className="px-2 pt-3 text-muted-foreground text-xs">
          Centang tim untuk menggabungkan data.
        </p>
        <div className="mt-2 flex flex-col gap-2">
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
  division: TeamDivision;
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
      <legend className="px-2 pb-1 font-medium text-xs text-muted-foreground">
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
              <label
                htmlFor={`scope-${team.id}`}
                className="flex min-h-11 min-w-0 flex-1 items-center gap-2 text-sm wrap-anywhere"
              >
                <Checkbox
                  id={`scope-${team.id}`}
                  checked={checked}
                  disabled={saving || (checked && lastOne)}
                  onCheckedChange={() => onToggle(team.id)}
                  aria-label={
                    checked
                      ? `Keluarkan ${team.name} dari gabungan`
                      : `Gabungkan ${team.name}`
                  }
                />
                {team.name}
              </label>
              <button
                type="button"
                aria-pressed={singleId === team.id}
                disabled={saving}
                onClick={() => onOnly(team.id)}
                aria-label={`Lihat ${team.name} saja`}
                className="min-h-11 shrink-0 rounded-lg px-2 text-primary text-xs hover:bg-raised focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50 aria-pressed:bg-secondary"
              >
                Tim ini saja
              </button>
            </li>
          );
        })}
      </ul>
    </fieldset>
  );
}
