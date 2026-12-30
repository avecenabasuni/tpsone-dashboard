import type { NotificationTab, SnoozeDays } from "@shared/schemas/notification";
import type { NotificationList, NotificationPriority } from "@shared/types";
import {
  type InfiniteData,
  infiniteQueryOptions,
  type QueryClient,
  queryOptions,
  useMutation,
  useQueryClient,
} from "@tanstack/react-query";
import { useEffect } from "react";
import { api } from "./api";
import { unwrap } from "./api-error";
import { applyRead, applySnooze, unreadAmong } from "./notification-cache";
import { queryKeys } from "./query-keys";

const POLL_MS = 60_000;
const CHANGE_KEY = "radar:notifications:changed";

/** Tab lain memuat ulang datanya sendiri sesuai sesi dan tim yang dipilih. */
export function useNotificationSync() {
  const queryClient = useQueryClient();
  useEffect(() => {
    function refresh(event: StorageEvent) {
      if (event.key === CHANGE_KEY) {
        void queryClient.invalidateQueries({
          queryKey: queryKeys.notifications.all,
        });
      }
    }
    window.addEventListener("storage", refresh);
    return () => window.removeEventListener("storage", refresh);
  }, [queryClient]);
}

export const unreadCountQueryOptions = queryOptions({
  queryKey: queryKeys.notifications.count,
  queryFn: () => unwrap(api.api.notifications.count.$get()),
  refetchInterval: POLL_MS,
  refetchOnWindowFocus: "always",
});

export const notificationsQueryOptions = (
  tab: NotificationTab,
  sort: "priority" | "newest",
  priority?: NotificationPriority,
) =>
  infiniteQueryOptions({
    queryKey: queryKeys.notifications.list(tab, sort, priority),
    queryFn: ({ pageParam }) =>
      unwrap(
        api.api.notifications.$get({
          query: { tab, sort, priority, before: pageParam },
        }),
      ),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (page) => page.next,
  });

export const preferencesQueryOptions = queryOptions({
  queryKey: queryKeys.notifications.preferences,
  queryFn: () => unwrap(api.api.notifications.preferences.$get()),
});

export const automationQueryOptions = queryOptions({
  queryKey: queryKeys.automation,
  queryFn: () => unwrap(api.api.automation.$get()),
});

type ListCache = InfiniteData<NotificationList, string | undefined>;

/** Ubah semua daftar yang sudah dimuat setelah server mengonfirmasi. */
async function patchCache(
  queryClient: QueryClient,
  patch: (page: NotificationList, tab: NotificationTab) => NotificationList,
  unread: (current: number, lists: NotificationList[]) => number,
): Promise<void> {
  const all = { queryKey: queryKeys.notifications.all };
  await queryClient.cancelQueries(all);
  const lists = queryClient.getQueriesData<ListCache>({
    queryKey: queryKeys.notifications.lists,
  });
  queryClient.setQueryData<{ unread: number }>(
    queryKeys.notifications.count,
    (count) =>
      count && {
        unread: unread(
          count.unread,
          lists.flatMap(([, data]) => data?.pages ?? []),
        ),
      },
  );
  for (const [key, data] of lists) {
    if (!data) continue;
    const tab = key[2] as NotificationTab;
    queryClient.setQueryData<ListCache>(key, {
      ...data,
      pages: data.pages.map((page) => patch(page, tab)),
    });
  }
}

function useConfirmed<Input>(
  send: (input: Input) => Promise<unknown>,
  apply: (queryClient: QueryClient, input: Input) => Promise<void>,
) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: send,
    onSuccess: (_, input: Input) => {
      try {
        localStorage.setItem(CHANGE_KEY, String(Date.now()));
      } catch {
        // Jika penyimpanan dibatasi, tab lain tetap diperbarui lewat polling.
      }
      return apply(queryClient, input);
    },
    onSettled: () =>
      queryClient.invalidateQueries({
        queryKey: queryKeys.notifications.all,
      }),
  });
}

/** `null` = tandai semua. */
export function useMarkRead() {
  return useConfirmed(
    (ids: string[] | null) =>
      unwrap(
        api.api.notifications.read.$post({
          json: ids ? { ids } : { all: true },
        }),
      ),
    (queryClient, ids) =>
      patchCache(
        queryClient,
        (page, tab) => applyRead(page, tab, ids, Date.now()),
        (current, lists) =>
          ids ? Math.max(0, current - unreadAmong(lists, ids)) : 0,
      ),
  );
}

export function useSnooze() {
  return useConfirmed(
    ({ id, days }: { id: string; days: SnoozeDays }) =>
      unwrap(
        api.api.notifications[":key"].snooze.$post({
          param: { key: id },
          json: { days },
        }),
      ),
    (queryClient, { id, days }) =>
      patchCache(
        queryClient,
        (page, tab) => applySnooze(page, tab, id, days),
        (current, lists) =>
          days ? Math.max(0, current - unreadAmong(lists, [id])) : current,
      ),
  );
}
