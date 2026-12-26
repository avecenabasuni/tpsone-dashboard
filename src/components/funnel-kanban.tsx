// Kanban Funnel: satu kolom per status funnel bersama. Kartu bisa diseret ke
// kolom lain (mouse/sentuh) atau dipindah lewat menu "Pindah ke" (keyboard).
// Pemindahan memakai PATCH yang sama dengan edit langsung di tabel, jadi izin
// dan validasi tetap di server. Data: semua deal sesuai filter (maks. 500).

import { formatTargetClose } from "@shared/deal-fields";
import { formatDealValue } from "@shared/format";
import {
  FUNNEL_STATUS_LABELS,
  FUNNEL_STATUSES,
  type FunnelStatus,
} from "@shared/funnel-status";
import type { ProjectView } from "@shared/types";
import { useQuery } from "@tanstack/react-query";
import { ArrowRightLeft, MoreHorizontal } from "lucide-react";
import { useState } from "react";
import { IconAction } from "@/components/icon-action";
import { QueryError } from "@/components/query-error";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Skeleton } from "@/components/ui/skeleton";
import { toastApiError } from "@/lib/api-error";
import { formatCompactMoney } from "@/lib/insights";
import { EXPORT_MAX_ROWS, fetchAllProjects } from "@/lib/project-export";
import { type FunnelFilters, useProjectInlineSave } from "@/lib/projects";
import { queryKeys } from "@/lib/query-keys";
import { cn } from "@/lib/utils";
import { SharedDealBadge } from "./funnel-status-badge";
import { ProductBadge } from "./product-badge";

function sums(items: ProjectView[]) {
  let idr = 0;
  let usd = 0;
  for (const p of items) {
    if (p.deal_currency === "IDR") idr += p.deal_value;
    else usd += p.deal_value;
  }
  return { idr, usd };
}

export function FunnelKanban({
  filters,
  column,
  onColumnChange,
  onOpen,
}: {
  filters: FunnelFilters;
  column: FunnelStatus;
  onColumnChange: (status: FunnelStatus) => void;
  onOpen: (project: ProjectView) => void;
}) {
  // Status funnel dari filter tidak dipakai: Kanban justru menampilkan semua status.
  const { funnel_status: _status, page: _page, ...rest } = filters;
  const key = queryKeys.projects.list({ ...rest, kanban: 1 });
  const query = useQuery({
    queryKey: key,
    queryFn: () => fetchAllProjects(rest),
  });
  const save = useProjectInlineSave();
  const [dragging, setDragging] = useState<string | null>(null);
  const [over, setOver] = useState<FunnelStatus | null>(null);
  const [announce, setAnnounce] = useState("");

  async function move(project: ProjectView, status: FunnelStatus) {
    if (project.funnel_status === status || !project.can_edit) return;
    try {
      await save(project, { funnel_status: status });
      setAnnounce(
        `${project.customer.name} dipindah ke ${FUNNEL_STATUS_LABELS[status]}.`,
      );
    } catch (error) {
      toastApiError(error);
    }
  }

  if (query.isPending) {
    return (
      <div className="grid gap-4 lg:grid-cols-3 xl:grid-cols-6">
        {FUNNEL_STATUSES.map((s) => (
          <Skeleton key={s} className="h-72 rounded-3xl" />
        ))}
      </div>
    );
  }
  if (query.isError) {
    return (
      <QueryError error={query.error} onRetry={() => void query.refetch()} />
    );
  }

  const items = query.data.items;
  const byStatus = new Map<FunnelStatus, ProjectView[]>(
    FUNNEL_STATUSES.map((s) => [s, items.filter((p) => p.funnel_status === s)]),
  );

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-2">
      {query.data.total > EXPORT_MAX_ROWS ? (
        <p className="text-muted-foreground text-xs">
          Menampilkan {EXPORT_MAX_ROWS} dari {query.data.total} deal. Persempit
          filter untuk melihat sisanya.
        </p>
      ) : null}
      <p role="status" className="sr-only">
        {announce}
      </p>
      <select
        className="h-10 w-full rounded-full border bg-card-solid px-3 text-sm lg:hidden"
        aria-label="Kolom Kanban"
        value={column}
        onChange={(event) => onColumnChange(event.target.value as FunnelStatus)}
      >
        {FUNNEL_STATUSES.map((status) => (
          <option key={status} value={status}>
            {FUNNEL_STATUS_LABELS[status]} ({byStatus.get(status)?.length})
          </option>
        ))}
      </select>
      <div className="scroll-fade-x flex min-h-0 flex-1 gap-4 overflow-x-auto pb-2">
        {FUNNEL_STATUSES.map((status) => {
          const cards = byStatus.get(status) ?? [];
          const total = sums(cards);
          return (
            <section
              key={status}
              aria-label={`${FUNNEL_STATUS_LABELS[status]}, ${cards.length} deal`}
              onDragOver={(event) => {
                if (!dragging) return;
                event.preventDefault();
                setOver(status);
              }}
              onDragLeave={() =>
                setOver((prev) => (prev === status ? null : prev))
              }
              onDrop={(event) => {
                event.preventDefault();
                const project = items.find((p) => p.id === dragging);
                setDragging(null);
                setOver(null);
                if (project) void move(project, status);
              }}
              className={cn(
                "max-h-[65dvh] min-h-0 w-full shrink-0 flex-col lg:flex lg:max-h-full lg:w-72 gap-3 rounded-3xl bg-card p-3 transition-[box-shadow,background-color] duration-200 ease-enterprise",
                column === status ? "flex" : "hidden",
                over === status && "ring-2 ring-ring",
              )}
            >
              <header className="flex flex-col gap-0.5 px-1">
                <div className="hidden items-center justify-between gap-2 lg:flex">
                  <h3 className="font-medium text-sm">
                    {FUNNEL_STATUS_LABELS[status]}
                  </h3>
                  <span className="rounded-full bg-raised px-2 py-0.5 text-muted-foreground text-xs tabular-nums">
                    {cards.length}
                  </span>
                </div>
                <span className="text-muted-foreground text-xs tabular-nums">
                  {formatCompactMoney(total.idr, "IDR")}
                  {total.usd > 0
                    ? ` · ${formatCompactMoney(total.usd, "USD")}`
                    : ""}
                </span>
              </header>
              <ul className="flex min-h-24 flex-col gap-2 overflow-y-auto">
                {cards.map((project) => (
                  <li
                    key={project.id}
                    draggable={project.can_edit}
                    onDragStart={(event) => {
                      setDragging(project.id);
                      event.dataTransfer.effectAllowed = "move";
                      event.dataTransfer.setData("text/plain", project.id);
                    }}
                    onDragEnd={() => {
                      setDragging(null);
                      setOver(null);
                    }}
                    className={cn(
                      "motion-lift flex flex-col gap-2 rounded-2xl bg-raised p-3 text-sm shadow-soft",
                      project.can_edit && "cursor-grab active:cursor-grabbing",
                      dragging === project.id && "opacity-50",
                    )}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <button
                        type="button"
                        className="min-w-0 text-left font-medium underline-offset-4 hover:underline"
                        onClick={() => onOpen(project)}
                      >
                        {project.customer.name}
                        {project.project_name && (
                          <span className="block text-muted-foreground text-xs">
                            {project.project_name}
                          </span>
                        )}
                      </button>
                      {project.can_edit ? (
                        <DropdownMenu>
                          <DropdownMenuTrigger asChild>
                            <IconAction
                              variant="ghost"
                              className="size-7 shrink-0"
                              label={`Pindahkan ${project.customer.name}`}
                            >
                              <MoreHorizontal />
                            </IconAction>
                          </DropdownMenuTrigger>
                          <DropdownMenuContent align="end">
                            <DropdownMenuLabel className="flex items-center gap-2 font-normal text-muted-foreground text-xs">
                              <ArrowRightLeft className="size-3.5" />
                              Pindah ke
                            </DropdownMenuLabel>
                            <DropdownMenuSeparator />
                            {FUNNEL_STATUSES.filter(
                              (s) => s !== project.funnel_status,
                            ).map((s) => (
                              <DropdownMenuItem
                                key={s}
                                onSelect={() => void move(project, s)}
                              >
                                {FUNNEL_STATUS_LABELS[s]}
                              </DropdownMenuItem>
                            ))}
                          </DropdownMenuContent>
                        </DropdownMenu>
                      ) : null}
                    </div>
                    <div className="flex flex-wrap gap-1">
                      {project.products.slice(0, 3).map((product) => (
                        <ProductBadge
                          key={product.id}
                          name={product.name}
                          color={product.color}
                          active={product.active}
                        />
                      ))}
                      <SharedDealBadge project={project} />
                    </div>
                    <div className="flex items-baseline justify-between gap-2 text-xs">
                      <span className="tabular-nums">
                        {formatDealValue(
                          project.deal_value,
                          project.deal_currency,
                        )}
                      </span>
                      <span className="text-muted-foreground">
                        {project.owner.short_name}
                      </span>
                    </div>
                    <div className="flex items-center justify-between gap-2 text-muted-foreground text-xs">
                      <span className="tabular-nums">
                        {project.target_close_month
                          ? formatTargetClose(project.target_close_month)
                          : "Tanpa target close"}
                      </span>
                      <span
                        className={cn(
                          "tabular-nums",
                          project.is_stale && "font-medium text-negative",
                        )}
                      >
                        {project.days_since_update} hari
                      </span>
                    </div>
                  </li>
                ))}
                {cards.length === 0 ? (
                  <li className="rounded-2xl border border-dashed p-4 text-center text-muted-foreground text-xs">
                    Belum ada deal
                  </li>
                ) : null}
              </ul>
            </section>
          );
        })}
      </div>
    </div>
  );
}
