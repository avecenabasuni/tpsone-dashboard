import {
  NOTIFICATION_KINDS,
  type NotificationKind,
  type NotificationPreferences,
} from "@shared/types";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { QueryError } from "@/components/query-error";
import { Card } from "@/components/ui/card";
import { LoadingBlock, Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
import { api } from "@/lib/api";
import { toastApiError, unwrap } from "@/lib/api-error";
import { KIND_INFO } from "@/lib/notification-text";
import { preferencesQueryOptions } from "@/lib/notifications";

const ADMIN_KINDS: NotificationKind[] = ["dq", "backup"];
const GROUPS: Record<NotificationKind, string> = {
  overdue: "Deal dan POC",
  deal_reg: "Deal dan POC",
  poc: "Deal dan POC",
  stale: "Deal dan POC",
  next_stage: "Deal dan POC",
  license: "Lisensi, Kontrak, dan Sertifikasi",
  certification: "Lisensi, Kontrak, dan Sertifikasi",
  renewal: "Lisensi, Kontrak, dan Sertifikasi",
  contract: "Lisensi, Kontrak, dan Sertifikasi",
  follow_up: "Aktivitas dan Tim",
  assigned: "Aktivitas dan Tim",
  mention: "Aktivitas dan Tim",
  escalation: "Aktivitas dan Tim",
  digest: "Aktivitas dan Tim",
  google: "Integrasi dan Sistem",
  backup: "Integrasi dan Sistem",
  dq: "Aktivitas dan Tim",
};

const EMAILS = [
  {
    field: "email_digest",
    label: "Ringkasan Senin",
    description: "Ringkasan mingguan juga dikirim ke email kantor Anda.",
  },
  {
    field: "email_reminders",
    label: "Pengingat Penting",
    description:
      "Maksimal satu email per hari kerja untuk target close dan POC yang lewat tenggat, lisensi dan sertifikat yang berakhir dalam 30 hari, serta eskalasi.",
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
    return (
      <LoadingBlock label="Memuat pengaturan notifikasi…">
        <Skeleton className="h-96 w-full rounded-xl" />
      </LoadingBlock>
    );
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
  const groups = new Map<string, NotificationKind[]>();
  for (const kind of kinds) {
    const title = GROUPS[kind];
    const group = groups.get(title);
    if (group) group.push(kind);
    else groups.set(title, [kind]);
  }

  const toggle = (kind: NotificationKind, on: boolean) =>
    mutation.mutate({
      ...saved,
      muted: on
        ? saved.muted.filter((muted) => muted !== kind)
        : [...saved.muted, kind],
    });

  return (
    <Card className="w-full min-w-0 px-(--panel-space)">
      <header className="grid gap-1">
        <h2 className="text-lg font-semibold">Notifikasi Saya</h2>
        <p className="text-muted-foreground text-xs">
          Perubahan disimpan otomatis. Pengingat deal dan kontrak yang Anda
          nonaktifkan tetap dapat diteruskan ke atasan jika belum
          ditindaklanjuti.
        </p>
      </header>
      {Array.from(groups, ([title, items]) => (
        <section key={title} className="grid gap-3">
          <h3 className="font-semibold text-base">{title}</h3>
          <ul className="grid gap-4">
            {items.map((kind) => (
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
      ))}
      {saved.email_available ? (
        <section aria-labelledby="email-prefs" className="grid gap-3">
          <h3 id="email-prefs" className="font-semibold text-base">
            Email
          </h3>
          <ul className="grid gap-4">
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
    </Card>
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
    <li className="flex min-h-11 items-center gap-4">
      <label
        htmlFor={id}
        className="grid min-h-11 min-w-0 flex-1 cursor-pointer content-center gap-1"
      >
        <span id={`${id}-label`} className="font-semibold text-sm">
          {label}
        </span>
        <span id={`${id}-hint`} className="block text-muted-foreground text-xs">
          {description}
        </span>
      </label>
      <Switch
        id={id}
        className="relative after:absolute after:inset-1/2 after:size-11 after:-translate-1/2"
        aria-labelledby={`${id}-label`}
        aria-describedby={`${id}-hint`}
        checked={checked}
        onCheckedChange={onChange}
      />
    </li>
  );
}
