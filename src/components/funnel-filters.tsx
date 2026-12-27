// Baris filter Funnel: pencarian, TPS, stage, dan sort tetap di baris;
// filter lain masuk popover "Filter lainnya". Filter aktif tampil sebagai
// chip yang bisa dihapus satu per satu.
import { PROJECT_SORTS, type ProjectSort } from "@shared/schemas/project";
import { Search, SlidersHorizontal, X } from "lucide-react";
import { useState } from "react";
import { IconAction } from "@/components/icon-action";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import type { FunnelFilters } from "@/lib/projects";
import { cn } from "@/lib/utils";

const ALL = "__all__";

export type FilterOption = { value: string; label: string };

/** Kunci filter di URL yang bisa dipilih lewat dropdown. */
export type FunnelFilterKey =
  | "tps"
  | "product"
  | "division"
  | "stage"
  | "status"
  | "funnel_status"
  | "deal_type"
  | "target_quarter"
  | "closed_quarter"
  | "team"
  | "focus"
  | "shared";

export type FunnelFilterOptions = Record<FunnelFilterKey, FilterOption[]>;

type FilterDef = {
  key: FunnelFilterKey;
  /** Dipakai di "Semua {label}" dan aria-label dropdown. */
  label: string;
  /** Awalan chip filter aktif. */
  chipLabel: string;
};

const INLINE_FILTERS: FilterDef[] = [
  { key: "tps", label: "pemilik", chipLabel: "Pemilik" },
  { key: "stage", label: "stage", chipLabel: "Stage" },
];

const POPOVER_FILTERS: FilterDef[] = [
  { key: "product", label: "produk", chipLabel: "Produk" },
  { key: "division", label: "divisi", chipLabel: "Divisi" },
  { key: "status", label: "status", chipLabel: "Status" },
  { key: "funnel_status", label: "status funnel", chipLabel: "Status funnel" },
  { key: "deal_type", label: "jenis deal", chipLabel: "Jenis deal" },
  { key: "target_quarter", label: "target close", chipLabel: "Target close" },
  { key: "closed_quarter", label: "kuartal selesai", chipLabel: "Selesai" },
  { key: "team", label: "tim", chipLabel: "Tim" },
  { key: "focus", label: "tindak lanjut", chipLabel: "Tindak lanjut" },
  { key: "shared", label: "deal", chipLabel: "Deal" },
];

const SORT_LABELS: Record<ProjectSort, string> = {
  updated_desc: "Terakhir diubah",
  created_desc: "Terbaru dibuat",
  customer_asc: "Customer A-Z",
  deal_value_idr_desc: "Deal value terbesar (Rp)",
  deal_value_usd_desc: "Deal value terbesar (US$)",
  stale_desc: "Paling lama tidak diupdate",
};

function FilterSelect({
  label,
  value,
  onChange,
  options,
  className,
}: {
  label: string;
  value: string | undefined;
  onChange: (value: string | undefined) => void;
  options: FilterOption[];
  className?: string;
}) {
  return (
    <Select
      value={value ?? ALL}
      onValueChange={(next) => onChange(next === ALL ? undefined : next)}
    >
      <SelectTrigger className={cn("w-full", className)} aria-label={label}>
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        <SelectItem value={ALL}>Semua {label}</SelectItem>
        {options.map((option) => (
          <SelectItem key={option.value} value={option.value}>
            {option.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

function FilterChip({
  label,
  value,
  onRemove,
}: {
  label: string;
  value: string;
  onRemove: () => void;
}) {
  return (
    <button
      type="button"
      aria-label={`Hapus filter ${label}: ${value}`}
      onClick={onRemove}
      className="inline-flex h-7 max-w-64 items-center gap-1.5 rounded-sm bg-raised pr-2 pl-3 text-xs outline-none transition-colors hover:bg-raised/70 focus-visible:ring-[3px] focus-visible:ring-ring/50"
    >
      <span className="shrink-0 text-muted-foreground">{label}:</span>
      <span className="truncate font-medium">{value}</span>
      <X className="size-3 shrink-0 text-muted-foreground" aria-hidden />
    </button>
  );
}

type FilterValues = Pick<FunnelFilters, FunnelFilterKey | "q" | "sort">;

function optionLabel(
  key: FunnelFilterKey,
  values: FilterValues,
  options: FunnelFilterOptions,
) {
  const value = values[key];
  return (
    options[key].find((option) => option.value === value)?.label ?? value ?? ""
  );
}

/** Kolom Kanban, urutan, dan halaman tidak membatasi hasil. */
export function funnelResultScope(
  values: FilterValues,
  options: FunnelFilterOptions,
) {
  const parts = [
    values.funnel_status
      ? `Status funnel ${optionLabel("funnel_status", values, options)}`
      : "Semua status funnel",
  ];
  for (const { key, label } of [...INLINE_FILTERS, ...POPOVER_FILTERS]) {
    if (key === "funnel_status" || !values[key]) continue;
    const value = optionLabel(key, values, options);
    parts.push(key === "shared" ? value : `${label} ${value}`);
  }
  if (values.q) parts.push(`pencarian “${values.q}”`);
  return parts.join(", ");
}

export function FunnelFilterBar({
  values,
  kanban,
  options,
  qInput,
  onQInputChange,
  onFilterChange,
  onClearAll,
}: {
  values: FilterValues;
  kanban: boolean;
  options: FunnelFilterOptions;
  qInput: string;
  onQInputChange: (value: string) => void;
  /** Patch ke search params; `undefined` menghapus kunci. */
  onFilterChange: (patch: Partial<FunnelFilters>) => void;
  onClearAll: () => void;
}) {
  const [popoverOpen, setPopoverOpen] = useState(false);
  const selectedOf = (key: FunnelFilterKey): string | undefined => values[key];
  const popoverActive = POPOVER_FILTERS.filter((def) => selectedOf(def.key));
  const chips = [...INLINE_FILTERS, ...POPOVER_FILTERS].filter((def) =>
    selectedOf(def.key),
  );
  const hasQuery = Boolean(values.q);
  const chipLabel = (def: FilterDef) =>
    kanban && def.key === "funnel_status"
      ? "Filter hasil di luar papan"
      : def.chipLabel;
  const clearQuery = () => {
    onQInputChange("");
    onFilterChange({ q: undefined });
  };

  return (
    <div className="flex flex-col gap-2">
      <div className="grid grid-cols-2 gap-2 lg:flex lg:flex-wrap lg:items-center">
        <div className="relative col-span-2 w-full lg:w-64 lg:max-w-full lg:flex-1 lg:basis-40">
          <Search
            className="absolute top-3 left-3 size-4 text-muted-foreground"
            aria-hidden
          />
          <Input
            className="pl-9"
            placeholder="Cari customer atau project"
            value={qInput}
            onChange={(event) => onQInputChange(event.target.value)}
            aria-label="Cari customer atau project"
          />
        </div>
        {INLINE_FILTERS.map((def) => (
          <FilterSelect
            key={def.key}
            label={def.label}
            value={selectedOf(def.key)}
            onChange={(next) =>
              onFilterChange({ [def.key]: next } as Partial<FunnelFilters>)
            }
            options={options[def.key]}
            className="lg:w-40"
          />
        ))}
        <div className="col-span-2 flex min-w-0 items-center gap-2 lg:contents">
          <Popover open={popoverOpen} onOpenChange={setPopoverOpen}>
            <PopoverTrigger asChild>
              <IconAction
                label="Filter lainnya"
                variant="outline"
                className={cn(
                  "relative border-border",
                  popoverActive.length > 0 && "border-primary/40 text-primary",
                )}
              >
                <SlidersHorizontal />
                {popoverActive.length > 0 ? (
                  <span className="absolute -right-1 -top-1 rounded-xs bg-brand px-1.5 text-white text-xs tabular-nums">
                    {popoverActive.length}
                  </span>
                ) : null}
              </IconAction>
            </PopoverTrigger>
            <PopoverContent
              collisionPadding={16}
              align="start"
              className="flex max-h-[var(--radix-popover-content-available-height)] w-[min(30rem,calc(100vw-2rem))] flex-col overflow-hidden p-0"
            >
              <div className="grid min-h-0 grid-cols-1 gap-3 overflow-y-auto overscroll-contain p-4 sm:grid-cols-2">
                {POPOVER_FILTERS.filter(
                  ({ key }) => options[key].length > 0,
                ).map((def) => (
                  <div key={def.key} className="flex min-w-0 flex-col gap-1.5">
                    <span className="text-muted-foreground text-xs">
                      {chipLabel(def)}
                    </span>
                    <FilterSelect
                      label={def.label}
                      value={selectedOf(def.key)}
                      onChange={(next) =>
                        onFilterChange({
                          [def.key]: next,
                        } as Partial<FunnelFilters>)
                      }
                      options={options[def.key]}
                    />
                  </div>
                ))}
              </div>
              <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-t px-4 py-2.5">
                <span className="text-muted-foreground text-xs">
                  {popoverActive.length > 0
                    ? `${popoverActive.length} filter aktif`
                    : "Belum ada filter aktif"}
                </span>
                <div className="flex items-center gap-1">
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    disabled={popoverActive.length === 0}
                    onClick={() =>
                      onFilterChange(
                        Object.fromEntries(
                          POPOVER_FILTERS.map((def) => [def.key, undefined]),
                        ),
                      )
                    }
                  >
                    Reset
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    onClick={() => setPopoverOpen(false)}
                  >
                    Selesai
                  </Button>
                </div>
              </div>
            </PopoverContent>
          </Popover>
          <Select
            value={values.sort ?? "updated_desc"}
            onValueChange={(sort) =>
              onFilterChange({
                sort:
                  sort === "updated_desc" ? undefined : (sort as ProjectSort),
              })
            }
          >
            <SelectTrigger
              className="min-w-0 max-lg:flex-1 lg:ml-auto lg:w-44"
              aria-label="Urutkan"
            >
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {PROJECT_SORTS.map((sort) => (
                <SelectItem key={sort} value={sort}>
                  {SORT_LABELS[sort]}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </div>
      {chips.length > 0 || hasQuery ? (
        <fieldset
          aria-label="Filter aktif"
          className="m-0 flex min-w-0 flex-wrap items-center gap-1.5 border-0 p-0"
        >
          {hasQuery ? (
            <FilterChip
              label="Pencarian"
              value={`"${values.q}"`}
              onRemove={clearQuery}
            />
          ) : null}
          {chips.map((def) => (
            <FilterChip
              key={def.key}
              label={chipLabel(def)}
              value={optionLabel(def.key, values, options)}
              onRemove={() =>
                onFilterChange({
                  [def.key]: undefined,
                } as Partial<FunnelFilters>)
              }
            />
          ))}
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="h-7 px-2.5 text-muted-foreground"
            onClick={onClearAll}
          >
            Hapus semua
          </Button>
        </fieldset>
      ) : null}
    </div>
  );
}
