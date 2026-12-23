// Perubahan optimistis pada daftar notifikasi yang sudah dimuat. Fungsi murni.
import type {
  NotificationTab,
  SnoozeDays,
} from "../../shared/schemas/notification";
import type { NotificationList } from "../../shared/types";

/** Jumlah notifikasi belum dibaca di antara `ids`, tanpa hitung ganda antar tab. */
export function unreadAmong(
  lists: readonly NotificationList[],
  ids: readonly string[],
): number {
  const unread = new Set<string>();
  for (const { items } of lists) {
    for (const item of items) {
      if (item.read_at === null && item.snoozed_until === null) {
        if (ids.includes(item.id)) unread.add(item.id);
      }
    }
  }
  return unread.size;
}

export function applyRead(
  list: NotificationList,
  tab: NotificationTab,
  ids: readonly string[] | null,
  now: number,
): NotificationList {
  // Server tidak menandai notifikasi yang sedang ditunda.
  if (tab === "snoozed") {
    return ids ? list : { ...list, unread: 0 };
  }
  const hit = (id: string) => ids === null || ids.includes(id);
  const read = list.items.filter((i) => i.read_at === null && hit(i.id));
  const items =
    tab === "unread"
      ? list.items.filter((i) => !hit(i.id))
      : list.items.map((i) =>
          i.read_at === null && hit(i.id) ? { ...i, read_at: now } : i,
        );
  return {
    ...list,
    items,
    unread: ids ? Math.max(0, list.unread - read.length) : 0,
  };
}

/** Notifikasi yang ditunda atau dimunculkan lagi pindah dari tab asalnya. */
export function applySnooze(
  list: NotificationList,
  tab: NotificationTab,
  id: string,
  days: SnoozeDays,
): NotificationList {
  const leaves = days === 0 ? tab === "snoozed" : tab !== "snoozed";
  const item = list.items.find((i) => i.id === id);
  if (!item || !leaves) return list;
  const wasUnread = days > 0 && item.read_at === null;
  return {
    ...list,
    items: list.items.filter((i) => i.id !== id),
    unread: Math.max(0, list.unread - (wasUnread ? 1 : 0)),
    snoozed: Math.max(0, list.snoozed + (days > 0 ? 1 : -1)),
  };
}
