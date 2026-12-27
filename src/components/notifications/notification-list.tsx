import type { NotificationTab } from "@shared/schemas/notification";
import type { NotificationView } from "@shared/types";
import { EmptyState } from "@/components/empty-state";
import { QueryError } from "@/components/query-error";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { type NotificationActions, NotificationRow } from "./notification-row";

const EMPTY: Record<NotificationTab, { title: string; description: string }> = {
  inbox: {
    title: "Tidak ada notifikasi",
    description: "Pengingat muncul di sini saat ada deal yang perlu ditindak.",
  },
  unread: {
    title: "Semua sudah dibaca",
    description: "Tidak ada notifikasi yang belum Anda baca.",
  },
  snoozed: {
    title: "Tidak ada yang ditunda",
    description: "Notifikasi yang Anda tunda menunggu di sini sampai waktunya.",
  },
};

type Props = NotificationActions & {
  teamNames?: ReadonlyMap<string, string>;
  tab: NotificationTab;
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
  ...actions
}: Props) {
  if (error && !items) {
    return <QueryError error={error} onRetry={onRetry} />;
  }
  if (!items) {
    return (
      <div className="flex flex-col gap-2" role="status">
        <span className="sr-only">Memuat notifikasi.</span>
        <Skeleton className="h-28 rounded-xl" />
        <Skeleton className="h-28 rounded-xl" />
        <Skeleton className="h-28 rounded-xl" />
      </div>
    );
  }
  return (
    <div className="flex flex-col gap-2">
      {items.length === 0 ? (
        <EmptyState {...EMPTY[tab]} />
      ) : (
        <ul className="flex flex-col gap-2">
          {items.map((view) => (
            <NotificationRow
              key={view.id}
              view={view}
              today={today}
              now={now}
              {...actions}
            />
          ))}
        </ul>
      )}
      {hasMore ? (
        <Button
          variant="outline"
          size="sm"
          className="self-center"
          disabled={loadingMore}
          onClick={onLoadMore}
        >
          {loadingMore ? "Memuat..." : "Muat lagi"}
        </Button>
      ) : null}
    </div>
  );
}
