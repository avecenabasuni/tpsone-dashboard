import { formatTanggal } from "@shared/format";
import type { ActivityView } from "@shared/types";
import { useState } from "react";
import { activityLabel } from "@/lib/activity-label";
import { PanelAvatar } from "./panel-patterns";
import { SearchDetailSheet } from "./search-detail";

export function PanelActivity({
  activity: a,
  showTeam = false,
  compact = false,
}: {
  activity: ActivityView;
  showTeam?: boolean;
  compact?: boolean;
}) {
  const [open, setOpen] = useState(false);
  return (
    <li className="text-sm [overflow-wrap:anywhere]">
      <button
        type="button"
        aria-haspopup="dialog"
        onClick={() => setOpen(true)}
        className="radar-action-row -mx-2 flex w-[calc(100%+1rem)] items-start gap-3 p-2 text-left"
      >
        <PanelAvatar name={a.personnel.short_name} />
        <span className="min-w-0 flex-1 space-y-1">
          <span className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
            <span className="flex flex-wrap items-baseline gap-x-2">
              <span className="font-semibold">{a.personnel.short_name}</span>
              <span className="text-xs text-muted-foreground">
                {activityLabel(a.type.name)}
              </span>
              {showTeam && (
                <span className="text-xs text-muted-foreground">
                  {a.tenant.name}
                </span>
              )}
            </span>
            <time
              dateTime={a.date}
              className="text-xs tabular-nums text-muted-foreground"
            >
              {formatTanggal(a.date)}
            </time>
          </span>
          <span
            className={
              compact
                ? "line-clamp-3 whitespace-pre-line leading-relaxed"
                : "block whitespace-pre-wrap"
            }
          >
            {a.summary}
          </span>
        </span>
      </button>
      {open && (
        <SearchDetailSheet
          detail={{ kind: "activity", item: a }}
          onClose={() => setOpen(false)}
        />
      )}
    </li>
  );
}
