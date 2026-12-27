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
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  itemDetail,
  itemName,
  itemState,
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
  onOpenItem: (view: NotificationView, item: NotificationItem) => void;
  /** Tautan di ringkasan mingguan diikuti. */
  onFollow: (view: NotificationView) => void;
  onRead: (view: NotificationView) => void;
  onSnooze: (view: NotificationView, days: SnoozeDays) => void;
};

type Props = NotificationActions & {
  teamNames?: ReadonlyMap<string, string>;
  view: NotificationView;
  today: string;
  now: number;
};

export function NotificationRow({
  teamNames,
  view,
  today,
  now,
  onOpenItem,
  onFollow,
  onRead,
  onSnooze,
}: Props) {
  const [expanded, setExpanded] = useState(false);
  const Icon = ICONS[view.kind];
  const unread = view.read_at === null && view.snoozed_until === null;
  const title = notificationTitle(view);
  const shown = expanded ? view.items : view.items.slice(0, VISIBLE_ITEMS);
  const hidden = view.items.length - shown.length;
  const notSent = view.total - view.items.length;

  return (
    <li className="flex flex-col gap-2 rounded-xl bg-raised p-3">
      <div className="flex items-start gap-3">
        <Icon
          className={cn(
            "mt-0.5 size-5 shrink-0",
            unread ? "text-primary" : "text-muted-foreground",
          )}
          aria-hidden="true"
        />
        <div className="min-w-0 flex-1">
          <h3
            className={cn(
              "text-sm leading-snug",
              unread ? "font-semibold" : "font-normal",
            )}
          >
            {title}
          </h3>
          <p className="flex flex-wrap items-center gap-x-2 text-muted-foreground text-xs">
            <time dateTime={new Date(view.at).toISOString()}>
              {relativeTime(view.at, now)}
            </time>
            {view.snoozed_until ? (
              <span>{snoozedText(view.snoozed_until)}</span>
            ) : null}
          </p>
        </div>
        {unread ? <Badge variant="outline">Baru</Badge> : null}
      </div>

      {view.digest ? (
        <DigestCard digest={view.digest} onFollow={() => onFollow(view)} />
      ) : null}

      {shown.length > 0 ? (
        <ul className="flex flex-col">
          {shown.map((item) => (
            <ItemButton
              key={item.id}
              item={item}
              teamName={
                item.project
                  ? teamNames?.get(item.project.tenant_id)
                  : undefined
              }
              escalation={view.kind === "escalation"}
              today={today}
              onOpen={() => onOpenItem(view, item)}
            />
          ))}
        </ul>
      ) : null}

      {!expanded && hidden > 0 ? (
        <Button
          variant="link"
          size="sm"
          className="h-auto self-start px-2"
          onClick={() => setExpanded(true)}
        >
          Tampilkan {hidden} lainnya
        </Button>
      ) : null}
      {hidden === 0 && notSent > 0 ? (
        <p className="px-2 text-muted-foreground text-xs">
          Menampilkan {view.items.length} dari {view.total}. Selebihnya ada di
          Funnel.
        </p>
      ) : null}

      <div className="flex flex-wrap items-center justify-end gap-1">
        {unread ? (
          <Button
            variant="ghost"
            size="sm"
            aria-label={`Tandai dibaca: ${title}`}
            onClick={() => onRead(view)}
          >
            <Check />
            Tandai dibaca
          </Button>
        ) : null}
        {view.snoozed_until ? (
          <Button
            variant="ghost"
            size="sm"
            aria-label={`Tampilkan sekarang: ${title}`}
            onClick={() => onSnooze(view, 0)}
          >
            <Eye />
            Tampilkan sekarang
          </Button>
        ) : (
          <SnoozeMenu title={title} onSnooze={(d) => onSnooze(view, d)} />
        )}
      </div>
    </li>
  );
}

function ItemButton({
  teamName,
  item,
  escalation,
  today,
  onOpen,
}: {
  teamName?: string;
  item: NotificationItem;
  escalation: boolean;
  today: string;
  onOpen: () => void;
}) {
  const facts = [
    teamName,
    itemDetail(item),
    itemState(item, today),
    escalation && item.person ? `Pemilik: ${item.person.full_name}` : "",
  ].filter(Boolean);

  return (
    <li>
      <button
        type="button"
        onClick={onOpen}
        className="flex w-full flex-col gap-0.5 rounded-lg px-2 py-1.5 text-left outline-none transition-colors hover:bg-muted focus-visible:ring-[3px] focus-visible:ring-ring/50"
      >
        <span className="break-words font-medium text-sm">
          {itemName(item)}
        </span>
        <span className="break-words text-muted-foreground text-xs">
          {facts.join(" · ")}
        </span>
        {item.excerpt ? (
          <span className="line-clamp-2 break-words text-xs">
            “{item.excerpt}”
          </span>
        ) : null}
      </button>
    </li>
  );
}

function SnoozeMenu({
  title,
  onSnooze,
}: {
  title: string;
  onSnooze: (days: SnoozeDays) => void;
}) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="sm" aria-label={`Tunda: ${title}`}>
          <Clock />
          Tunda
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
