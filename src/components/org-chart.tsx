import { ROLE_LABELS } from "@shared/org";
import type { PersonnelView } from "@shared/types";
import { ChevronRight } from "lucide-react";
import { useState } from "react";
import { Badge } from "@/components/ui/badge";
import { buildOrgTree, countDescendants, type OrgNode } from "@/lib/org-tree";
import { cn } from "@/lib/utils";

function OrgBranch({ node, depth }: { node: OrgNode; depth: number }) {
  // Dua level teratas terbuka; sisanya dibuka sesuai kebutuhan.
  const [open, setOpen] = useState(depth < 2);
  const { person, reports } = node;
  const total = countDescendants(node);
  const listId = `org-${person.id}`;

  return (
    <li className="flex flex-col gap-2">
      <div
        className={cn(
          "flex min-h-14 items-center gap-3 rounded-2xl bg-raised px-3 py-2.5",
          !person.active && "opacity-70",
        )}
      >
        {reports.length > 0 ? (
          <button
            type="button"
            onClick={() => setOpen((value) => !value)}
            aria-expanded={open}
            aria-controls={listId}
            aria-label={`${open ? "Tutup" : "Buka"} bawahan ${person.full_name}`}
            className="flex size-8 shrink-0 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <ChevronRight
              className={cn(
                "size-4 transition-transform duration-200 ease-enterprise motion-reduce:transition-none",
                open && "rotate-90",
              )}
            />
          </button>
        ) : (
          <span className="size-8 shrink-0" aria-hidden />
        )}
        <div className="flex min-w-0 flex-1 flex-col">
          <span className="truncate font-medium text-sm">
            {person.full_name}
          </span>
          <span className="truncate text-muted-foreground text-xs">
            {person.title ?? person.email}
          </span>
        </div>
        <div className="flex shrink-0 items-center gap-1.5">
          {total > 0 ? (
            <span className="hidden text-muted-foreground text-xs tabular-nums sm:inline">
              {total} orang
            </span>
          ) : null}
          <Badge variant="secondary">{ROLE_LABELS[person.role]}</Badge>
          {person.active ? null : <Badge variant="outline">Nonaktif</Badge>}
        </div>
      </div>
      {reports.length > 0 && open ? (
        <ul
          id={listId}
          className="ml-4 flex flex-col gap-2 border-border border-l pl-4 sm:ml-7"
        >
          {reports.map((child) => (
            <OrgBranch key={child.person.id} node={child} depth={depth + 1} />
          ))}
        </ul>
      ) : null}
    </li>
  );
}

/** Struktur organisasi dari daftar personnel yang terlihat oleh actor. */
export function OrgChart({ people }: { people: PersonnelView[] }) {
  const tree = buildOrgTree(people);
  return (
    <ul
      aria-label="Struktur organisasi"
      className="flex max-w-4xl flex-col gap-2"
    >
      {tree.map((node) => (
        <OrgBranch key={node.person.id} node={node} depth={0} />
      ))}
    </ul>
  );
}
