import type { SnoozeDays } from "@shared/schemas/notification";
import type {
  NotificationItem,
  NotificationKind,
  NotificationView,
} from "@shared/types";
import {
  AtSign,
  Award,
  CalendarClock,
  CalendarRange,
  Check,
  Clock,
  DatabaseBackup,
  Eye,
  FileWarning,
  FlaskConical,
  KeyRound,
  ListTodo,
  type LucideIcon,
  Milestone,
  RefreshCw,
  ScanSearch,
  Target,
  TriangleAlert,
  UserPlus,
} from "lucide-react";
import { useState } from "react";

import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  itemName,
  notificationAction,
  notificationCopy,
  notificationTitle,
  relativeTime,
  snoozedText,
} from "@/lib/notification-text";
import { cn } from "@/lib/utils";
import { DigestCard } from "./digest-card";

const ICONS: Record<NotificationKind, LucideIcon> = {
  overdue: CalendarClock,
  license: KeyRound,
  deal_reg: FileWarning,
  poc: FlaskConical,
  stale: Clock,
  certification: Award,
  renewal: RefreshCw,
  contract: RefreshCw,
  next_stage: Milestone,
  dq: Target,
  follow_up: ListTodo,
  google: ScanSearch,
  backup: DatabaseBackup,
  assigned: UserPlus,
  mention: AtSign,
  escalation: TriangleAlert,
  digest: CalendarRange,
};

const VISIBLE_ITEMS = 3;

export type NotificationActions = {
  pending?: ReadonlySet<string>;
  onOpenItem: (view: NotificationView, item: NotificationItem) => void;
  /** Tautan di ringkasan mingguan diikuti. */
  onFollow: (view: NotificationView) => void;
  onRead: (view: NotificationView) => void;
  onSnooze: (view: NotificationView, days: SnoozeDays) => void;
};

type Props = NotificationActions & {
  teamNames?: ReadonlyMap<string, string>;
  tone: string;
  view: NotificationView;
  today: string;
  now: number;
};

export function NotificationRow({
  tone,
  teamNames,
  view,
  today,
  now,
  pending,
  onOpenItem,
  onFollow,
  onRead,
  onSnooze,
}: Props) {
  const [expanded, setExpanded] = useState(false);
  const saving = pending?.has(view.id) || pending?.has("all");
  const Icon = ICONS[view.kind];
  const unread = view.read_at === null && view.snoozed_until === null;

  const shown = expanded ? view.items : view.items.slice(0, VISIBLE_ITEMS);
  const hidden = view.items.length - shown.length;
  const notSent = view.total - view.items.length;
  const single = view.total === 1 ? view.items[0] : undefined;
  const rows = shown.map((item) => ({
    item,
    ...notificationCopy(item, today, view.kind === "escalation"),
  }));
  const title = single && rows[0] ? rows[0].title : notificationTitle(view);
  return (
    <li
      aria-busy={saving}
      className="group/notification relative py-3 pl-12 max-[360px]:pl-10"
    >
      {unread && (
        <span className="absolute left-0 top-3 z-10 size-2 rounded-full bg-primary ring-2 ring-popover">
          <span className="sr-only">Belum dibaca</span>
        </span>
      )}
      <Icon
        className={cn(
          "absolute left-0 top-3 size-9 rounded-full bg-raised/70 p-2 max-[360px]:size-8",
          tone,
        )}
        aria-hidden="true"
      />
      <div className="flex flex-wrap items-baseline justify-between gap-x-2 gap-y-1 pb-1">
        <h4
          className={cn(
            "min-w-0 flex-1 basis-40 text-sm leading-5 [overflow-wrap:anywhere]",
            unread ? "font-bold" : "font-medium",
          )}
        >
          {title}
        </h4>
        <time
          className="shrink-0 text-muted-foreground text-xs"
          dateTime={new Date(view.at).toISOString()}
        >
          {relativeTime(view.at, now)}
        </time>
      </div>
      {view.snoozed_until && (
        <p className="text-muted-foreground text-xs">
          {snoozedText(view.snoozed_until)}
        </p>
      )}
      {view.digest && (
        <DigestCard digest={view.digest} onFollow={() => onFollow(view)} />
      )}
      {shown.length > 0 && (
        <ul className="space-y-3">
          {rows.map(({ item, title: itemTitle, body }) => {
            const target = item.contract ?? item.project;
            const team = target && teamNames?.get(target.tenant_id);
            return (
              <li
                key={item.id}
                className={cn(
                  !single && "relative",
                  "text-xs leading-5 [overflow-wrap:anywhere]",
                )}
              >
                {!single && <p className="font-semibold">{itemTitle}</p>}
                {team && (
                  <p className="text-muted-foreground text-xs">{team}</p>
                )}
                {body && <p className="text-muted-foreground">{body}</p>}
                {item.excerpt && (
                  <p className="line-clamp-2">“{item.excerpt}”</p>
                )}
                <button
                  type="button"
                  onClick={() => onOpenItem(view, item)}
                  className="min-h-11 max-w-[calc(100%-6rem)] text-left font-semibold text-primary before:absolute before:inset-0 before:rounded-xl hover:before:bg-control-hover/30 hover:underline focus-visible:before:ring-2 focus-visible:before:ring-ring"
                  title={team ? `Buka di tim ${team}` : undefined}
                  aria-label={`${notificationAction(item)}: ${itemName(item)}${team ? ` di tim ${team}` : ""}`}
                >
                  {notificationAction(item)}
                </button>
              </li>
            );
          })}
        </ul>
      )}
      {view.items.length > VISIBLE_ITEMS ? (
        <Button
          variant="link"
          size="sm"
          className="h-auto self-start px-2"
          aria-expanded={expanded}
          onClick={() => setExpanded(!expanded)}
        >
          {expanded ? "Tampilkan lebih sedikit" : `Tampilkan ${hidden} lainnya`}
        </Button>
      ) : null}
      {hidden === 0 && notSent > 0 ? (
        <p className="px-2 text-muted-foreground text-xs">
          Menampilkan {view.items.length} dari {view.total} item.
        </p>
      ) : null}

      <div
        className={cn(
          "relative flex justify-end gap-1",
          single && "absolute right-0 bottom-2.5",
          view.digest &&
            "absolute top-auto right-0 -mt-11 group-has-[details[open]]/notification:static group-has-[details[open]]/notification:mt-0",
        )}
      >
        {unread ? (
          <Button
            variant="ghost"
            size="sm"
            title="Tandai dibaca"
            className="size-11 px-0 text-muted-foreground sm:size-10"
            aria-label={`Tandai dibaca: ${title}`}
            disabled={saving}
            onClick={() => onRead(view)}
          >
            <Check />
          </Button>
        ) : null}
        {view.snoozed_until ? (
          <Button
            variant="ghost"
            size="sm"
            title="Tampilkan sekarang"
            className="size-11 px-0 text-muted-foreground sm:size-10"
            aria-label={`Tampilkan sekarang: ${title}`}
            disabled={saving}
            onClick={() => onSnooze(view, 0)}
          >
            <Eye />
          </Button>
        ) : (
          <SnoozeMenu
            disabled={saving}
            title={title}
            onSnooze={(d) => onSnooze(view, d)}
          />
        )}
      </div>
    </li>
  );
}

function SnoozeMenu({
  disabled,
  title,
  onSnooze,
}: {
  disabled?: boolean;
  title: string;
  onSnooze: (days: SnoozeDays) => void;
}) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          disabled={disabled}
          variant="ghost"
          size="sm"
          title="Tunda"
          className="size-11 px-0 text-muted-foreground sm:size-10"
          aria-label={`Tunda: ${title}`}
        >
          <Clock />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuItem onSelect={() => onSnooze(1)}>Besok</DropdownMenuItem>
        <DropdownMenuItem onSelect={() => onSnooze(3)}>3 hari</DropdownMenuItem>
        <DropdownMenuItem onSelect={() => onSnooze(7)}>
          1 minggu
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
