import { NOTIFICATION_KINDS, type NotificationKind } from "@shared/types";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { QueryError } from "@/components/query-error";
import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
import { api } from "@/lib/api";
import { toastApiError, unwrap } from "@/lib/api-error";
import { KIND_INFO } from "@/lib/notification-text";
import { preferencesQueryOptions } from "@/lib/notifications";

/** Jenis notifikasi yang diterima. Setiap perubahan langsung disimpan. */
export function NotificationSettings({
  hasSubordinates,
  isAdmin,
}: {
  hasSubordinates: boolean;
  isAdmin: boolean;
}) {
  const queryClient = useQueryClient();
  const query = useQuery(preferencesQueryOptions);
  const { queryKey } = preferencesQueryOptions;

  const mutation = useMutation({
    mutationFn: (muted: NotificationKind[]) =>
      unwrap(api.api.notifications.preferences.$put({ json: { muted } })),
    // Berurutan, supaya jawaban lama tidak menimpa pilihan yang lebih baru.
    scope: { id: "notification-preferences" },
    onMutate: async (muted) => {
      await queryClient.cancelQueries({ queryKey });
      const previous = queryClient.getQueryData(queryKey);
      queryClient.setQueryData(queryKey, { muted });
      return previous;
    },
    onSuccess: () => toast.success("Preferensi disimpan."),
    onError: (error, _muted, previous) => {
      queryClient.setQueryData(queryKey, previous);
      toastApiError(error);
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey }),
  });

  if (query.isPending) {
    return <Skeleton className="h-96 max-w-xl rounded-xl" />;
  }
  if (query.isError) {
    return (
      <QueryError error={query.error} onRetry={() => void query.refetch()} />
    );
  }

  const muted = new Set(query.data.muted);
  const toggle = (kind: NotificationKind, on: boolean) => {
    const next = new Set(muted);
    if (on) next.delete(kind);
    else next.add(kind);
    mutation.mutate([...next]);
  };

  return (
    <div className="flex max-w-xl flex-col gap-3">
      <p className="text-muted-foreground text-sm">
        Pilih pengingat yang muncul di panel notifikasi Anda. Pengingat deal
        yang dimatikan tetap diteruskan ke atasan bila tidak ditindak.
      </p>
      <ul className="flex flex-col divide-y rounded-xl bg-raised px-4">
        {NOTIFICATION_KINDS.filter(
          (kind) =>
            (kind !== "escalation" || hasSubordinates) &&
            (kind !== "dq" || isAdmin),
        ).map((kind) => (
          <li key={kind} className="flex items-center gap-4 py-3">
            <label htmlFor={`notify-${kind}`} className="min-w-0 flex-1">
              <span className="block font-medium text-sm">
                {KIND_INFO[kind].label}
              </span>
              <span
                id={`notify-${kind}-hint`}
                className="block text-muted-foreground text-xs"
              >
                {KIND_INFO[kind].description}
              </span>
            </label>
            <Switch
              id={`notify-${kind}`}
              aria-describedby={`notify-${kind}-hint`}
              checked={!muted.has(kind)}
              onCheckedChange={(on) => toggle(kind, on)}
            />
          </li>
        ))}
      </ul>
    </div>
  );
}
