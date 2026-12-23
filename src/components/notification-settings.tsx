import {
  NOTIFICATION_KINDS,
  type NotificationKind,
  type NotificationPreferences,
} from "@shared/types";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { QueryError } from "@/components/query-error";
import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
import { api } from "@/lib/api";
import { toastApiError, unwrap } from "@/lib/api-error";
import { KIND_INFO } from "@/lib/notification-text";
import { preferencesQueryOptions } from "@/lib/notifications";

const ADMIN_KINDS: NotificationKind[] = ["dq", "backup"];
const EMAILS = [
  {
    field: "email_digest",
    label: "Ringkasan Senin",
    description: "Ringkasan mingguan juga dikirim ke email kantor Anda.",
  },
  {
    field: "email_reminders",
    label: "Pengingat penting",
    description:
      "Target close yang lewat, lisensi dan sertifikat dalam 30 hari, POC lewat tenggat, dan eskalasi. Paling banyak satu email per hari kerja.",
  },
] as const;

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
    mutationFn: ({ email_available, ...json }: NotificationPreferences) =>
      unwrap(api.api.notifications.preferences.$put({ json })),
    // Berurutan, supaya jawaban lama tidak menimpa pilihan yang lebih baru.
    scope: { id: "notification-preferences" },
    onMutate: async (next) => {
      await queryClient.cancelQueries({ queryKey });
      const previous = queryClient.getQueryData(queryKey);
      queryClient.setQueryData(queryKey, next);
      return previous;
    },
    onSuccess: () => toast.success("Preferensi disimpan."),
    onError: (error, _next, previous) => {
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

  const saved = query.data;
  const kinds = NOTIFICATION_KINDS.filter(
    (kind) =>
      (kind !== "escalation" || hasSubordinates) &&
      (!ADMIN_KINDS.includes(kind) || isAdmin),
  );
  const toggle = (kind: NotificationKind, on: boolean) =>
    mutation.mutate({
      ...saved,
      muted: on
        ? saved.muted.filter((muted) => muted !== kind)
        : [...saved.muted, kind],
    });

  return (
    <div className="flex max-w-xl flex-col gap-6">
      <section className="flex flex-col gap-3">
        <p className="text-muted-foreground text-sm">
          Pilih pengingat yang muncul di panel notifikasi Anda. Pengingat deal
          yang dimatikan tetap diteruskan ke atasan bila tidak ditindak.
        </p>
        <ul className="flex flex-col divide-y rounded-xl bg-raised px-4">
          {kinds.map((kind) => (
            <PreferenceSwitch
              key={kind}
              id={`notify-${kind}`}
              {...KIND_INFO[kind]}
              checked={!saved.muted.includes(kind)}
              onChange={(on) => toggle(kind, on)}
            />
          ))}
        </ul>
      </section>
      {saved.email_available ? (
        <section aria-labelledby="email-prefs" className="flex flex-col gap-3">
          <h2 id="email-prefs" className="font-medium">
            Email
          </h2>
          <ul className="flex flex-col divide-y rounded-xl bg-raised px-4">
            {EMAILS.map(({ field, label, description }) => (
              <PreferenceSwitch
                key={field}
                id={field}
                label={label}
                description={description}
                checked={saved[field]}
                onChange={(on) => mutation.mutate({ ...saved, [field]: on })}
              />
            ))}
          </ul>
        </section>
      ) : null}
    </div>
  );
}

function PreferenceSwitch({
  id,
  label,
  description,
  checked,
  onChange,
}: {
  id: string;
  label: string;
  description: string;
  checked: boolean;
  onChange: (on: boolean) => void;
}) {
  return (
    <li className="flex items-center gap-4 py-3">
      <label htmlFor={id} className="min-w-0 flex-1">
        <span className="block font-medium text-sm">{label}</span>
        <span id={`${id}-hint`} className="block text-muted-foreground text-xs">
          {description}
        </span>
      </label>
      <Switch
        id={id}
        aria-describedby={`${id}-hint`}
        checked={checked}
        onCheckedChange={onChange}
      />
    </li>
  );
}
