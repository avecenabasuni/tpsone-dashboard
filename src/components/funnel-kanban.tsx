// Kanban Funnel: satu kolom per status funnel bersama. Kartu bisa diseret ke
// kolom lain (mouse/sentuh) atau dipindah lewat menu "Pindah ke" (keyboard).
// Pemindahan memakai PATCH yang sama dengan edit langsung di tabel, jadi izin
// dan validasi tetap di server. Batas data sama dengan ekspor.

import { formatDealValue, formatNumber } from "@shared/format";
import {
  FUNNEL_STATUS_LABELS,
  FUNNEL_STATUSES,
  type FunnelStatus,
} from "@shared/funnel-status";
import type { ProjectView } from "@shared/types";
import { useQuery } from "@tanstack/react-query";
import { ArrowRightLeft, MoreHorizontal } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { IconAction } from "@/components/icon-action";
import { QueryError } from "@/components/query-error";
import { TargetClose } from "@/components/target-close";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Skeleton } from "@/components/ui/skeleton";
import { useWideScreen } from "@/hooks/use-wide-screen";
import { toastApiError } from "@/lib/api-error";
import { formatCompactMoney } from "@/lib/insights";
import { EXPORT_MAX_ROWS, fetchAllProjects } from "@/lib/project-export";
import { type FunnelFilters, useProjectInlineSave } from "@/lib/projects";
import { queryKeys } from "@/lib/query-keys";
import { funnelText } from "@/lib/status-colors";
import { cn } from "@/lib/utils";
import { ProjectOwners } from "./project-owners";
import { ProjectProducts } from "./project-table";
import { StageChip } from "./stage-chip";

function sums(items: ProjectView[]) {
  let idr = 0;
  let usd = 0;
  for (const p of items) {
    if (p.deal_currency === "IDR") idr += p.deal_value;
    else usd += p.deal_value;
  }
  return { idr, usd };
}

// Geser hanya area papan saat kolom aktif berubah, tanpa menggeser halaman.
function showColumn(element: HTMLElement | null) {
  if (element?.parentElement) {
    element.parentElement.scrollLeft = element.offsetLeft;
  }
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
  const wide = useWideScreen();
  const [dragging, setDragging] = useState<string | null>(null);
  const [over, setOver] = useState<FunnelStatus | null>(null);
  const [announce, setAnnounce] = useState("");
  const [moved, setMoved] = useState<ProjectView | null>(null);
  const byStatus = useMemo(() => {
    const grouped = new Map<FunnelStatus, ProjectView[]>();
    for (const status of FUNNEL_STATUSES) grouped.set(status, []);
    for (const project of query.data?.items ?? []) {
      grouped.get(project.funnel_status)?.push(project);
    }
    return grouped;
  }, [query.data?.items]);
  useEffect(() => {
    if (!moved) return;
    const timeout = window.setTimeout(() => setMoved(null), 1100);
    return () => window.clearTimeout(timeout);
  }, [moved]);

  async function move(project: ProjectView, status: FunnelStatus) {
    if (project.funnel_status === status || !project.can_edit) return;
    try {
      const saved = await save(project, { funnel_status: status });
      setMoved(saved);
      const confirmation = `${project.customer.name} dipindah ke ${FUNNEL_STATUS_LABELS[saved.funnel_status]}.`;
      if (wide) setAnnounce(confirmation);
      else toast.success(confirmation);
    } catch (error) {
      toastApiError(error);
    }
  }

  if (query.isPending) {
    return (
      <div
        role="status"
        className="grid grid-cols-1 gap-4 lg:grid-cols-3 xl:grid-cols-6"
      >
        <span className="sr-only">Memuat papan Kanban…</span>
        {FUNNEL_STATUSES.map((s, index) => (
          <Skeleton
            key={s}
            className={cn("h-72 rounded-xl", index > 0 && "hidden lg:block")}
          />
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
  const source = dragging ? items.find((p) => p.id === dragging) : null;

  return (
    <div className="funnel-board flex min-h-0 flex-1 flex-col gap-2">
      <p role="status" className="sr-only">
        {announce}
      </p>
      <div className="flex shrink-0 flex-wrap items-center gap-x-4 gap-y-2">
        <label className="flex w-full items-center gap-2 text-sm lg:w-auto">
          Kolom Aktif
          <select
            className={cn(
              "h-10 min-w-0 flex-1 rounded-lg border border-input bg-raised px-3 text-sm",
              funnelText[column],
            )}
            value={column}
            onChange={(event) =>
              onColumnChange(event.target.value as FunnelStatus)
            }
          >
            {FUNNEL_STATUSES.map((status) => (
              <option
                key={status}
                value={status}
                className={funnelText[status]}
              >
                {FUNNEL_STATUS_LABELS[status]} (
                {formatNumber(byStatus.get(status)?.length ?? 0)})
              </option>
            ))}
          </select>
        </label>
        <p className="text-muted-foreground text-xs">
          Papan mencakup semua status funnel.{" "}
          {query.data.total > EXPORT_MAX_ROWS
            ? `Menampilkan ${formatNumber(items.length)} dari ${formatNumber(query.data.total)} deal. Persempit filter untuk melihat sisanya.`
            : `${formatNumber(items.length)} deal.`}
        </p>
      </div>
      <div className="scroll-fade-x relative flex min-h-0 flex-1 gap-4 overflow-x-auto pb-2">
        {FUNNEL_STATUSES.map((status) => {
          const cards = byStatus.get(status) ?? [];
          const total = sums(cards);
          return (
            <section
              key={status}
              ref={column === status ? showColumn : undefined}
              aria-current={column === status ? "true" : undefined}
              aria-label={`${FUNNEL_STATUS_LABELS[status]}, ${cards.length} deal`}
              onDragOver={(event) => {
                if (!source || source.funnel_status === status) return;
                event.preventDefault();
                setOver(status);
              }}
              onDragLeave={(event) => {
                if (
                  event.relatedTarget instanceof Node &&
                  event.currentTarget.contains(event.relatedTarget)
                )
                  return;
                setOver((prev) => (prev === status ? null : prev));
              }}
              onDrop={(event) => {
                event.preventDefault();
                setDragging(null);
                setOver(null);
                if (source) void move(source, status);
              }}
              className={cn(
                "max-h-[65dvh] min-h-0 w-full shrink-0 flex-col lg:flex lg:max-h-full lg:w-72 gap-3 rounded-3xl glass-panel bg-card p-3 transition-[box-shadow,background-color] duration-200 ease-enterprise",
                column === status
                  ? "flex lg:ring-1 lg:ring-inset lg:ring-primary/50"
                  : "hidden",
                over === status && "ring-2 ring-ring bg-primary/5",
              )}
            >
              <header className="flex flex-col gap-0.5 px-1">
                <div className="hidden items-center justify-between gap-2 lg:flex">
                  <h3 className={cn("font-medium text-sm", funnelText[status])}>
                    {FUNNEL_STATUS_LABELS[status]}
                  </h3>
                  <span className="rounded-sm bg-raised px-2 py-0.5 text-muted-foreground text-xs tabular-nums">
                    {cards.length}
                  </span>
                </div>
                <span className="text-muted-foreground text-xs tabular-nums">
                  {formatCompactMoney(total.idr, "IDR")}
                  {total.usd > 0 && (
                    <span className="ml-3">
                      {formatCompactMoney(total.usd, "USD")}
                    </span>
                  )}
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
                      "funnel-card flex flex-col gap-2 rounded-2xl bg-raised p-3 text-sm shadow-soft",
                      project.can_edit && "cursor-grab active:cursor-grabbing",
                      dragging === project.id && "funnel-dragging opacity-50",
                      moved?.id === project.id &&
                        moved.funnel_status === status &&
                        "funnel-landed ring-2 ring-inset ring-primary/60",
                    )}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <button
                        type="button"
                        className="min-h-10 min-w-0 flex-1 wrap-anywhere text-left font-medium underline decoration-muted-foreground/40 underline-offset-4 hover:decoration-current"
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
                            {wide ? (
                              <IconAction
                                variant="ghost"
                                className="size-7 shrink-0"
                                label={`Pindahkan ${project.customer.name}`}
                              >
                                <MoreHorizontal />
                              </IconAction>
                            ) : (
                              <Button
                                variant="outline"
                                className="min-h-11 px-2"
                                aria-label={`Pindahkan ${project.customer.name}`}
                              >
                                Pindah
                              </Button>
                            )}
                          </DropdownMenuTrigger>
                          <DropdownMenuContent align="end">
                            <DropdownMenuLabel className="flex items-center gap-2 font-normal text-muted-foreground text-xs">
                              <ArrowRightLeft className="size-3.5" />
                              {wide
                                ? "Pindah ke"
                                : `Pindahkan ${project.customer.name} ke`}
                            </DropdownMenuLabel>
                            <DropdownMenuSeparator />
                            {FUNNEL_STATUSES.filter(
                              (s) => s !== project.funnel_status,
                            ).map((s) => (
                              <DropdownMenuItem
                                className="max-lg:min-h-11"
                                key={s}
                                onSelect={() => void move(project, s)}
                              >
                                <span className={funnelText[s]}>
                                  {FUNNEL_STATUS_LABELS[s]}
                                </span>
                              </DropdownMenuItem>
                            ))}
                          </DropdownMenuContent>
                        </DropdownMenu>
                      ) : null}
                    </div>
                    <ProjectOwners project={project} />
                    <div className="flex flex-wrap gap-1">
                      {project.current_stage && (
                        <StageChip stage={project.current_stage} />
                      )}
                      <ProjectProducts project={project} inline={!wide} />
                    </div>
                    <div className="flex items-baseline justify-between gap-2 text-xs">
                      <span className="tabular-nums">
                        {formatDealValue(
                          project.deal_value,
                          project.deal_currency,
                        )}
                      </span>
                    </div>
                    <div className="flex items-center justify-between gap-2 text-muted-foreground text-xs">
                      <span className="tabular-nums">
                        {project.target_close_month ? (
                          <TargetClose value={project.target_close_month} />
                        ) : (
                          "Tanpa target close"
                        )}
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
