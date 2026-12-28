import { ROLE_LABELS } from "@shared/org";
import type { PersonnelView } from "@shared/types";
import { ChevronRight } from "lucide-react";
import { type ReactNode, useState } from "react";
import { buildOrgTree, type OrgNode } from "@/lib/org-tree";
import { cn } from "@/lib/utils";

export function positionLabel(person: PersonnelView) {
  const role = ROLE_LABELS[person.role];
  const title = person.title?.trim();
  if (
    !title ||
    title.toLowerCase() === role.toLowerCase() ||
    person.memberships.some((m) => m.active && m.tenant.name === title)
  )
    return role;
  if (person.role === "gm" && title.toLowerCase() === "general manager")
    return title;
  return role + " " + title;
}

function OrgBranch({
  node,
  depth,
  renderActions,
}: {
  node: OrgNode;
  depth: number;
  renderActions?: (person: PersonnelView) => ReactNode;
}) {
  // Dua level teratas terbuka; sisanya dibuka sesuai kebutuhan.
  const [open, setOpen] = useState(depth < 2);
  const { person, reports } = node;
  const listId = `org-${person.id}`;

  const teams = person.memberships
    .filter((m) => m.active)
    .map((m) => m.tenant.name);
  const products = [...new Set(person.products.map((p) => p.name))];
  const info = (
    <>
      {reports.length ? (
        <ChevronRight
          aria-hidden
          className={cn(
            "size-4 shrink-0 text-muted-foreground transition-transform motion-reduce:transition-none",
            open && "rotate-90",
          )}
        />
      ) : (
        <span className="w-4 shrink-0" aria-hidden />
      )}
      <span className="grid min-w-0 flex-1 gap-y-0.5 text-sm md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] md:items-center md:gap-x-4">
        <span className="flex min-w-0 flex-col">
          <span className="font-medium [overflow-wrap:anywhere]">
            {person.full_name}
          </span>
          <span className="flex flex-wrap gap-x-2 text-muted-foreground text-xs">
            {positionLabel(person)}
          </span>
        </span>
        <span className="flex min-w-0 flex-col text-muted-foreground text-xs md:text-sm">
          {teams.length ? (
            <span className="[overflow-wrap:anywhere]">{teams.join(", ")}</span>
          ) : null}
          {person.role === "staff" && products.length ? (
            <span className="text-xs [overflow-wrap:anywhere]">
              {products.join(", ")}
            </span>
          ) : null}
        </span>
      </span>
    </>
  );

  return (
    <li>
      <div className="flex min-h-14 items-center gap-2 rounded-lg px-1 sm:px-3">
        {reports.length ? (
          <button
            type="button"
            onClick={() => setOpen((value) => !value)}
            aria-expanded={open}
            aria-controls={open ? listId : undefined}
            aria-label={`${open ? "Tutup" : "Buka"} bawahan ${person.full_name}`}
            className="flex min-w-0 flex-1 cursor-pointer items-center gap-3 rounded-lg py-3 text-left hover:bg-raised focus-visible:ring-2 focus-visible:ring-ring"
          >
            {info}
          </button>
        ) : (
          <div className="flex min-w-0 flex-1 items-center gap-3 py-3">
            {info}
          </div>
        )}
        {renderActions?.(person)}
      </div>
      {reports.length > 0 && open ? (
        <ul
          id={listId}
          className={cn(
            "border-l border-border pl-1 sm:ml-5 sm:pl-4",
            depth < 2 ? "ml-2" : "ml-0",
          )}
        >
          {reports.map((child) => (
            <OrgBranch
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

/** Struktur organisasi dari daftar personnel yang terlihat oleh actor. */
export function OrgChart({
  people,
  renderActions,
}: {
  people: PersonnelView[];
  renderActions?: (person: PersonnelView) => ReactNode;
}) {
  const tree = buildOrgTree(people);
  return (
    <ul
      aria-label="Struktur Organisasi"
      className="divide-y rounded-xl glass-panel bg-card p-3 sm:p-4"
    >
      {tree.map((node) => (
        <OrgBranch
          key={node.person.id}
          node={node}
          depth={0}
          renderActions={renderActions}
        />
      ))}
    </ul>
  );
}
