// Kontrol tambahan Funnel: mode Tabel/Kanban, pilihan kolom, tampilan
// tersimpan, dan bulk edit deal terpilih.

import {
  DEAL_TYPE_LABELS,
  DEAL_TYPES,
  type DealType,
} from "@shared/deal-fields";
import {
  FUNNEL_STATUS_LABELS,
  FUNNEL_STATUSES,
  type FunnelStatus,
} from "@shared/funnel-status";
import type {
  FunnelViewState,
  ProjectBulkUpdateInput,
} from "@shared/schemas/saved-views";
import type { SavedViewView } from "@shared/types";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Bookmark,
  Columns3,
  Kanban,
  Loader2,
  Rows3,
  Trash2,
  X,
} from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { ActionHint, IconAction } from "@/components/icon-action";
import { TargetClose } from "@/components/target-close";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { funnelText } from "@/lib/status-colors";
import { api } from "@/lib/api";
import { toastApiError, unwrap } from "@/lib/api-error";
import { queryKeys } from "@/lib/query-keys";
import {
  createSavedView,
  deleteSavedView,
  funnelSavedViewsQueryOptions,
  savedViewsKey,
} from "@/lib/saved-views";
import { compactHiddenColumns, FUNNEL_COLUMN_OPTIONS } from "./project-table";

export type FunnelMode = "table" | "kanban";

export function ViewModeToggle({
  value,
  onChange,
}: {
  value: FunnelMode;
  onChange: (value: FunnelMode) => void;
}) {
  return (
    <ToggleGroup
      type="single"
      variant="outline"
      value={value}
      onValueChange={(next) => {
        if (next === "table" || next === "kanban") onChange(next);
      }}
      aria-label="Tampilan Funnel"
      className="flex [&_[aria-checked=true]]:bg-brand [&_[aria-checked=true]]:text-white"
    >
      <ActionHint label="Tabel">
        <ToggleGroupItem value="table" aria-label="Tabel">
          <Rows3 />
        </ToggleGroupItem>
      </ActionHint>
      <ActionHint label="Kanban">
        <ToggleGroupItem value="kanban" aria-label="Kanban">
          <Kanban />
        </ToggleGroupItem>
      </ActionHint>
    </ToggleGroup>
  );
}

export function ColumnChooser({
  hidden,
  onChange,
}: {
  hidden: readonly string[];
  onChange: (hidden: string[]) => void;
}) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          aria-label="Pilih kolom"
          variant="outline"
          className="hidden border-border lg:inline-flex"
        >
          <Columns3 />
          Kolom
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="max-h-96 overflow-y-auto">
        <DropdownMenuItem onSelect={() => onChange(compactHiddenColumns())}>
          Ringkas TPS dan PS
        </DropdownMenuItem>
        {hidden.length > 0 ? (
          <DropdownMenuItem onSelect={() => onChange([])}>
            Tampilkan semua kolom
          </DropdownMenuItem>
        ) : null}
        <DropdownMenuSeparator />
        <DropdownMenuLabel className="font-normal text-muted-foreground text-xs">
          Kolom yang tampil di tabel
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        {FUNNEL_COLUMN_OPTIONS.map((column) => (
          <DropdownMenuCheckboxItem
            key={column.id}
            checked={!hidden.includes(column.id)}
            // Menu tetap terbuka supaya bisa memilih beberapa kolom sekaligus.
            onSelect={(event) => event.preventDefault()}
            onCheckedChange={(checked) =>
              onChange(
                checked
                  ? hidden.filter((id) => id !== column.id)
                  : [...hidden, column.id],
              )
            }
          >
            {column.label}
          </DropdownMenuCheckboxItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

export function SavedViewsMenu({
  current,
  onApply,
}: {
  current: FunnelViewState;
  onApply: (view: SavedViewView) => void;
}) {
  const queryClient = useQueryClient();
  const views = useQuery(funnelSavedViewsQueryOptions);
  const [naming, setNaming] = useState(false);
  const [name, setName] = useState("");
  const create = useMutation({
    mutationFn: () =>
      createSavedView({ page: "funnel", name: name.trim(), state: current }),
    onSuccess: async (view) => {
      toast.success(`Tampilan "${view.name}" disimpan.`);
      setNaming(false);
      setName("");
      await queryClient.invalidateQueries({ queryKey: savedViewsKey });
    },
    onError: toastApiError,
  });
  const remove = useMutation({
    mutationFn: (view: SavedViewView) => deleteSavedView(view.id),
    onSuccess: async (_data, view) => {
      toast.success(`Tampilan "${view.name}" dihapus.`);
      await queryClient.invalidateQueries({ queryKey: savedViewsKey });
    },
    onError: toastApiError,
  });
  const items = views.data?.items ?? [];

  if (naming) {
    return (
      <form
        className="flex items-center gap-1"
        onSubmit={(event) => {
          event.preventDefault();
          if (name.trim()) create.mutate();
        }}
      >
        <Input
          autoFocus
          className="h-10 w-48"
          placeholder="Nama tampilan"
          aria-label="Nama Tampilan"
          maxLength={60}
          value={name}
          onChange={(event) => setName(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Escape") setNaming(false);
          }}
        />
        <Button type="submit" disabled={!name.trim() || create.isPending}>
          {create.isPending ? (
            <Loader2 className="motion-safe:animate-spin" />
          ) : null}
          Simpan
        </Button>
        <IconAction
          type="button"
          variant="ghost"
          label="Batal"
          onClick={() => setNaming(false)}
        >
          <X />
        </IconAction>
      </form>
    );
  }

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <IconAction
          label="Tampilan Tersimpan"
          variant="outline"
          className="border-border"
        >
          <Bookmark />
        </IconAction>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-64">
        <DropdownMenuLabel className="font-normal text-muted-foreground text-xs">
          Tampilan Tersimpan (filter, kolom, mode)
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        {items.length === 0 ? (
          <p className="px-2 py-1.5 text-muted-foreground text-sm">
            Belum ada tampilan tersimpan.
          </p>
        ) : (
          items.map((view) => (
            <div key={view.id} className="flex items-center gap-1">
              <DropdownMenuItem
                className="min-w-0 flex-1"
                onSelect={() => onApply(view)}
              >
                <span className="truncate">{view.name}</span>
              </DropdownMenuItem>
              <IconAction
                variant="ghost"
                size="icon-sm"
                className="text-muted-foreground hover:text-destructive"
                label={`Hapus tampilan ${view.name}`}
                onClick={() => remove.mutate(view)}
              >
                <Trash2 />
              </IconAction>
            </div>
          ))
        )}
        <DropdownMenuSeparator />
        <DropdownMenuItem onSelect={() => setNaming(true)}>
          Simpan tampilan ini...
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

const isFunnelStatus = (value: string): value is FunnelStatus =>
  (FUNNEL_STATUSES as readonly string[]).includes(value);
const isDealType = (value: string): value is DealType =>
  (DEAL_TYPES as readonly string[]).includes(value);

const KEEP = "__keep__";
const CLEAR = "__clear__";

/** Bar bulk edit untuk deal yang dicentang di tabel. */
export function BulkEditBar({
  ids,
  onClear,
}: {
  ids: string[];
  onClear: () => void;
}) {
  const queryClient = useQueryClient();
  const [status, setStatus] = useState(KEEP);
  const [dealType, setDealType] = useState(KEEP);
  const [targetClose, setTargetClose] = useState("");
  const [distributor, setDistributor] = useState("");
  const patch: ProjectBulkUpdateInput["patch"] = {
    ...(isFunnelStatus(status) ? { funnel_status: status } : {}),
    ...(dealType === CLEAR
      ? { deal_type: null }
      : isDealType(dealType)
        ? { deal_type: dealType }
        : {}),
    ...(targetClose ? { target_close_month: targetClose } : {}),
    ...(distributor.trim() ? { distributor: distributor.trim() } : {}),
  };
  const ready = Object.keys(patch).length > 0;
  const apply = useMutation({
    mutationFn: () =>
      unwrap(api.api.projects.bulk.$post({ json: { ids, patch } })),
    onSuccess: async (result) => {
      const ok = result.items.filter((r) => r.ok).length;
      const failed = result.items.filter((r) => !r.ok);
      if (ok > 0) toast.success(`${ok} deal diperbarui.`);
      if (failed.length > 0) {
        toast.error(`${failed.length} deal gagal: ${failed[0]?.error ?? ""}`, {
          duration: 8000,
        });
      }
      setStatus(KEEP);
      setDealType(KEEP);
      setTargetClose("");
      setDistributor("");
      onClear();
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: queryKeys.projects.all }),
        queryClient.invalidateQueries({ queryKey: queryKeys.reports.all }),
      ]);
    },
    onError: toastApiError,
  });

  return (
    <section
      aria-label="Ubah deal terpilih"
      className="flex flex-wrap items-center gap-2 rounded-2xl glass-panel bg-card p-2 shadow-soft"
    >
      <span className="px-2 font-medium text-sm tabular-nums">
        {ids.length} deal dipilih
      </span>
      <Select value={status} onValueChange={setStatus}>
        <SelectTrigger className="h-9 w-40" aria-label="Status Funnel Baru">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value={KEEP}>Status tetap</SelectItem>
          {FUNNEL_STATUSES.map((s) => (
            <SelectItem key={s} value={s}>
              <span className={funnelText[s]}>{FUNNEL_STATUS_LABELS[s]}</span>
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      <Select value={dealType} onValueChange={setDealType}>
        <SelectTrigger className="h-9 w-40" aria-label="Jenis Deal Baru">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value={KEEP}>Jenis tetap</SelectItem>
          {DEAL_TYPES.map((t) => (
            <SelectItem key={t} value={t}>
              {DEAL_TYPE_LABELS[t]}
            </SelectItem>
          ))}
          <SelectItem value={CLEAR}>Kosongkan jenis</SelectItem>
        </SelectContent>
      </Select>
      <div className="flex items-center gap-1.5">
        <Input
          type="month"
          className="h-9 w-40"
          aria-label="Target Close Baru"
          value={targetClose}
          onChange={(event) => setTargetClose(event.target.value)}
        />
        {targetClose && <TargetClose value={targetClose} quarterOnly />}
      </div>
      <Input
        className="h-9 w-44"
        placeholder="Distributor"
        aria-label="Distributor Baru"
        maxLength={100}
        value={distributor}
        onChange={(event) => setDistributor(event.target.value)}
      />
      <Button
        size="sm"
        disabled={!ready || apply.isPending}
        onClick={() => apply.mutate()}
      >
        {apply.isPending ? (
          <Loader2 className="motion-safe:animate-spin" />
        ) : null}
        Terapkan
      </Button>
      <Button size="sm" variant="ghost" onClick={onClear}>
        Batal pilih
      </Button>
    </section>
  );
}
