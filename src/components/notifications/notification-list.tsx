import type { NotificationTab } from "@shared/schemas/notification";
import type { NotificationView } from "@shared/types";
import { EmptyState } from "@/components/empty-state";
import { QueryError } from "@/components/query-error";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { priorityLabels, priorityOf } from "@/lib/notification-text";
import { type NotificationActions, NotificationRow } from "./notification-row";

const priorityTone = {
  urgent: "text-destructive",
  attention: "text-warning",
  info: "text-primary",
};
const EMPTY: Record<NotificationTab, { title: string; description: string }> = {
  inbox: {
    title: "Tidak ada notifikasi",
    description:
      "Pengingat akan muncul saat ada deal yang perlu ditindaklanjuti.",
  },
  unread: {
    title: "Semua sudah dibaca",
    description: "Notifikasi baru akan muncul di sini.",
  },
  snoozed: {
    title: "Tidak ada yang ditunda",
    description:
      "Notifikasi yang ditunda akan muncul di sini sampai waktu pengingat tiba.",
  },
};

type Props = NotificationActions & {
  teamNames?: ReadonlyMap<string, string>;
  tab: NotificationTab;
  grouped?: boolean;
  filtered?: boolean;
  onResetFilter?: () => void;
  /** `undefined` selama halaman pertama dimuat. */
  items: NotificationView[] | undefined;
  error: unknown;
  today: string;
  now: number;
  hasMore: boolean;
  loadingMore: boolean;
  onRetry: () => void;
  onLoadMore: () => void;
};

export function NotificationList({
  tab,
  items,
  error,
  today,
  now,
  hasMore,
  loadingMore,
  onRetry,
  onLoadMore,
  grouped = true,
  filtered = false,
  onResetFilter,
  ...actions
}: Props) {
  if (error && !items?.length) {
    return <QueryError error={error} onRetry={onRetry} />;
  }
  if (!items) {
    return (
      <div className="flex flex-col gap-2" role="status">
        <span className="sr-only">Memuat notifikasi…</span>
        <Skeleton className="h-28 rounded-xl" />
        <Skeleton className="h-28 rounded-xl" />
        <Skeleton className="h-28 rounded-xl" />
      </div>
    );
  }
  const groups = grouped
    ? (["urgent", "attention", "info"] as const).map((priority) => ({
        priority,
        rows: items.filter((view) => priorityOf(view, today) === priority),
      }))
    : [{ priority: null, rows: items }];
  return (
    <div className="flex flex-col">
      {!error &&
        items.length === 0 &&
        (filtered ? (
          <EmptyState
            title="Tidak ada notifikasi untuk filter ini"
            description="Pilih prioritas lain atau tampilkan semua prioritas."
            action={
              onResetFilter && (
                <Button variant="outline" onClick={onResetFilter}>
                  Tampilkan semua prioritas
                </Button>
              )
            }
          />
        ) : (
          <EmptyState {...EMPTY[tab]} />
        ))}
      {groups.map(
        ({ priority, rows }) =>
          rows.length > 0 && (
            <section
              key={priority ?? "newest"}
              className="border-b last:border-0"
            >
              {priority && (
                <h3
                  className={`pt-4 pb-1 font-bold text-sm ${priorityTone[priority]}`}
                >
                  {priorityLabels[priority]}
                </h3>
              )}
              <ul className="divide-y divide-border/60">
                {rows.map((view) => (
                  <NotificationRow
                    key={view.id}
                    view={view}
                    today={today}
                    now={now}
                    tone={priorityTone[priorityOf(view, today)]}
                    {...actions}
                  />
                ))}
              </ul>
            </section>
          ),
      )}
      {error ? (
        <QueryError error={error} onRetry={onRetry} />
      ) : hasMore ? (
        <Button
          variant="outline"
          size="sm"
          className="self-center"
          aria-busy={loadingMore}
          disabled={loadingMore}
          onClick={onLoadMore}
        >
          {loadingMore ? "Memuat…" : "Muat lagi"}
        </Button>
      ) : null}
    </div>
  );
}
