import type { NotificationTab, SnoozeDays } from "@shared/schemas/notification";
import type { NotificationList } from "@shared/types";
import {
  type InfiniteData,
  infiniteQueryOptions,
  type QueryClient,
  type QueryKey,
  queryOptions,
  useMutation,
  useQueryClient,
} from "@tanstack/react-query";
import { api } from "./api";
import { toastApiError, unwrap } from "./api-error";
import { applyRead, applySnooze, unreadAmong } from "./notification-cache";
import { queryKeys } from "./query-keys";

const POLL_MS = 60_000;

export const unreadCountQueryOptions = queryOptions({
  queryKey: queryKeys.notifications.count,
  queryFn: () => unwrap(api.api.notifications.count.$get()),
  refetchInterval: POLL_MS,
  refetchOnWindowFocus: "always",
});

export const notificationsQueryOptions = (tab: NotificationTab) =>
  infiniteQueryOptions({
    queryKey: queryKeys.notifications.list(tab),
    queryFn: ({ pageParam }) =>
      unwrap(api.api.notifications.$get({ query: { tab, before: pageParam } })),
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
type Snapshot = [QueryKey, unknown][];

/** Ubah semua daftar yang sudah dimuat; kembalikan isi lama untuk rollback. */
async function patchCache(
  queryClient: QueryClient,
  patch: (page: NotificationList, tab: NotificationTab) => NotificationList,
  unread: (current: number, lists: NotificationList[]) => number,
): Promise<Snapshot> {
  const all = { queryKey: queryKeys.notifications.all };
  await queryClient.cancelQueries(all);
  const snapshot = queryClient.getQueriesData(all);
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
  return snapshot;
}

function useOptimistic<Input>(
  send: (input: Input) => Promise<unknown>,
  apply: (queryClient: QueryClient, input: Input) => Promise<Snapshot>,
) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: send,
    onMutate: (input: Input) => apply(queryClient, input),
    onError: (error, _input, snapshot) => {
      for (const [key, data] of snapshot ?? []) {
        queryClient.setQueryData(key, data);
      }
      toastApiError(error);
    },
    onSettled: () =>
      queryClient.invalidateQueries({
        queryKey: queryKeys.notifications.all,
      }),
  });
}

/** `null` = tandai semua. */
export function useMarkRead() {
  return useOptimistic(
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
  return useOptimistic(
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
