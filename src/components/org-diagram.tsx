import type { PersonnelView } from "@shared/types";
import { ChevronDown, Minus, Plus, Scan } from "lucide-react";
import {
  type ReactNode,
  useCallback,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { buildOrgTree, type OrgNode } from "@/lib/org-tree";
import { IconAction } from "./icon-action";
import { positionLabel } from "./org-chart";
import "./org-diagram.css";

type Actions = (person: PersonnelView) => ReactNode;

function Branch({
  node,
  depth,
  renderActions,
}: {
  node: OrgNode;
  depth: number;
  renderActions?: Actions;
}) {
  const { person, reports } = node;
  const [open, setOpen] = useState(
    () => depth < (window.matchMedia("(max-width: 767px)").matches ? 1 : 2),
  );
  const button = useRef<HTMLButtonElement>(null);
  const anchor = useRef<number | null>(null);
  const teams = person.memberships
    .filter((m) => m.active)
    .map((m) => m.tenant.name);
  const title = positionLabel(person);
  const groupId = `reports-${person.id}`;
  const expanded = reports.length > 0 && open;
  // Pertahankan posisi atasan di layar ketika lebar cabang berubah.
  useLayoutEffect(() => {
    const trigger = button.current;
    const viewport = trigger?.closest(".org-viewport");
    if (trigger && viewport && anchor.current !== null) {
      const bounds = viewport.getBoundingClientRect();
      const pos = trigger.getBoundingClientRect();
      // Di ponsel, pusatkan cabang agar konektor dan kedua sisi kartu terlihat.
      const x =
        bounds.width < 600
          ? bounds.left + (bounds.width - pos.width) / 2
          : Math.max(bounds.left + 24, anchor.current);
      viewport.scrollLeft += pos.left - x;
      if (expanded) {
        const bottom = bounds.bottom;
        const top = pos.bottom;
        // Sisakan ruang untuk melihat awal cabang yang baru dibuka.
        viewport.scrollTop += Math.max(0, top + 160 - bottom);
      }
      anchor.current = null;
    }
  }, [expanded]);
  return (
    <li>
      <div className="org-person relative flex w-36 flex-col rounded-2xl bg-card-solid p-2 sm:w-42 sm:p-3 shadow-soft">
        <div className="flex items-start justify-between gap-1">
          <div className="min-w-0 [overflow-wrap:anywhere]">
            <div className="font-semibold text-sm">{person.full_name}</div>
            <div className="text-muted-foreground text-xs">
              {title}
              {teams.length === 1 && teams[0] && !title.endsWith(teams[0]) && (
                <span
                  className={
                    person.role === "staff" ? "block" : "whitespace-nowrap"
                  }
                >
                  {" "}
                  {teams[0]}
                </span>
              )}
            </div>
          </div>
          {renderActions?.(person)}
        </div>
        {reports.length > 0 ? (
          <button
            ref={button}
            type="button"
            aria-expanded={open}
            aria-controls={open ? groupId : undefined}
            aria-label={`${open ? "Tutup" : "Buka"} ${reports.length} bawahan ${person.full_name}`}
            className="mt-1 flex min-h-8 cursor-pointer items-center justify-between rounded-lg text-primary text-xs hover:bg-raised focus-visible:ring-2 focus-visible:ring-ring"
            onClick={() => {
              anchor.current =
                button.current?.getBoundingClientRect().left ?? null;
              setOpen(!open);
            }}
          >
            {reports.length} bawahan
            <ChevronDown className={open ? "size-4 rotate-180" : "size-4"} />
          </button>
        ) : null}
      </div>
      {expanded ? (
        <ul
          id={groupId}
          className={
            reports.every(
              (child) => child.person.role === "staff" && !child.reports.length,
            )
              ? "org-staff"
              : undefined
          }
        >
          {reports.map((child) => (
            <Branch
              key={child.person.id}
              node={child}
              depth={depth + 1}
              renderActions={renderActions}
            />
          ))}
        </ul>
      ) : null}
    </li>
  );
}

export function OrgDiagram({
  people,
  renderActions,
}: {
  people: PersonnelView[];
  renderActions?: Actions;
}) {
  const tree = buildOrgTree(people);
  const roots = tree.filter((node) => node.reports.length);
  const independent = tree.filter((node) => !node.reports.length);
  const viewport = useRef<HTMLDivElement>(null);
  const content = useRef<HTMLUListElement>(null);
  const [zoom, setZoom] = useState(100);
  const drag = useRef<{
    x: number;
    y: number;
    left: number;
    top: number;
  } | null>(null);
  const center = useCallback(() => {
    const box = viewport.current;
    if (box)
      box.scrollTo({ left: (box.scrollWidth - box.clientWidth) / 2, top: 0 });
  }, []);
  useLayoutEffect(() => {
    if (content.current) content.current.style.zoom = String(zoom / 100);
    center();
  }, [zoom, center]);
  function fit() {
    if (!viewport.current || !content.current) return;
    const next = Math.max(
      40,
      Math.min(
        100,
        Math.floor(
          ((viewport.current.clientWidth - 24) / content.current.offsetWidth) *
            100,
        ),
      ),
    );
    if (next === zoom) center();
    else setZoom(next);
  }
  return (
    <div className="grid min-w-0 gap-5">
      {roots.length > 0 ? (
        <section
          aria-label="Diagram struktur organisasi"
          className="min-w-0 rounded-3xl bg-card"
        >
          <div className="flex items-center justify-end gap-1 p-2">
            <IconAction
              label="Perkecil diagram"
              variant="ghost"
              disabled={zoom <= 40}
              onClick={() => setZoom(Math.max(40, zoom - 10))}
            >
              <Minus />
            </IconAction>
            <button
              type="button"
              className="h-10 w-15 cursor-pointer rounded-xl text-xs tabular-nums hover:bg-raised"
              aria-label="Ukuran asli"
              onClick={() => (zoom === 100 ? center() : setZoom(100))}
            >
              {zoom}%
            </button>
            <IconAction
              label="Perbesar diagram"
              variant="ghost"
              disabled={zoom >= 150}
              onClick={() => setZoom(Math.min(150, zoom + 10))}
            >
              <Plus />
            </IconAction>
            <IconAction
              label="Sesuaikan lebar diagram"
              variant="ghost"
              onClick={fit}
            >
              <Scan />
            </IconAction>
          </div>
          <div
            ref={viewport}
            className="org-viewport max-h-[max(22rem,calc(100dvh-18rem))] cursor-grab overflow-auto overscroll-contain rounded-b-3xl px-1 pb-6 sm:px-3 active:cursor-grabbing"
            onPointerDown={(event) => {
              if (
                event.pointerType !== "mouse" ||
                event.button !== 0 ||
                (event.target as Element).closest("button")
              )
                return;
              const box = event.currentTarget;
              if (
                event.clientX - box.getBoundingClientRect().left >=
                  box.clientWidth ||
                event.clientY - box.getBoundingClientRect().top >=
                  box.clientHeight
              )
                return;
              box.setPointerCapture(event.pointerId);
              drag.current = {
                x: event.clientX,
                y: event.clientY,
                left: box.scrollLeft,
                top: box.scrollTop,
              };
            }}
            onLostPointerCapture={() => {
              drag.current = null;
            }}
            onPointerMove={(event) => {
              const start = drag.current;
              if (
                start &&
                event.currentTarget.hasPointerCapture(event.pointerId)
              ) {
                event.currentTarget.scrollTo(
                  start.left + start.x - event.clientX,
                  start.top + start.y - event.clientY,
                );
              }
            }}
          >
            <ul
              ref={content}
              className="org-tree mx-auto flex w-max select-none"
            >
              {roots.map((node) => (
                <Branch
                  key={node.person.id}
                  node={node}
                  depth={0}
                  renderActions={renderActions}
                />
              ))}
            </ul>
          </div>
        </section>
      ) : null}
      {independent.length > 0 ? (
        <section>
          <h2 className="mb-2 font-medium">
            {independent.every((n) => n.person.role === "admin")
              ? "Admin aplikasi"
              : "Tanpa jalur pelaporan di tampilan ini"}
          </h2>
          <ul className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {independent.map(({ person }) => (
              <li
                key={person.id}
                className="flex items-center justify-between gap-2 rounded-2xl bg-card px-4 py-2"
              >
                <div className="min-w-0 [overflow-wrap:anywhere]">
                  <div className="font-medium text-sm">{person.full_name}</div>
                  <div className="text-muted-foreground text-xs">
                    {positionLabel(person)}
                  </div>
                </div>
                {renderActions?.(person)}
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </div>
  );
}
