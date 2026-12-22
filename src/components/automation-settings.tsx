import { zodResolver } from "@hookform/resolvers/zod";
import { formatNumber } from "@shared/format";
import {
  type AutomationJob,
  type AutomationUpdateInput,
  automationUpdateSchema,
  ESCALATE_DAYS_MAX,
} from "@shared/schemas/notification";
import type { AutomationView } from "@shared/types";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Play } from "lucide-react";
import { useForm } from "react-hook-form";
import { toast } from "sonner";
import { QueryError } from "@/components/query-error";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { api } from "@/lib/api";
import { toastApiError, unwrap } from "@/lib/api-error";
import { jobResultText, lastRunText } from "@/lib/notification-text";
import { automationQueryOptions } from "@/lib/notifications";
import { queryKeys } from "@/lib/query-keys";

const JOB_INFO: Record<AutomationJob, { title: string; schedule: string }> = {
  reminders: {
    title: "Pengingat harian",
    schedule:
      "Setiap hari pukul 07.00 WIB. Memeriksa deal dan sertifikat, lalu meneruskan yang dibiarkan ke atasan.",
  },
  digest: {
    title: "Ringkasan mingguan",
    schedule: "Setiap Senin pukul 07.30 WIB. Satu ringkasan per orang.",
  },
};

/** Ambang eskalasi dan jadwal otomatis. Hanya admin. */
export function AutomationSettings() {
  const query = useQuery(automationQueryOptions);

  if (query.isPending) {
    return <Skeleton className="h-72 max-w-xl rounded-xl" />;
  }
  if (query.isError) {
    return (
      <QueryError error={query.error} onRetry={() => void query.refetch()} />
    );
  }
  return (
    <div className="flex max-w-xl flex-col gap-6">
      <EscalationForm days={query.data.escalate_days} />
      <section aria-labelledby="schedules" className="flex flex-col gap-3">
        <h2 id="schedules" className="font-medium">
          Jadwal
        </h2>
        {query.data.enabled ? null : (
          <p className="rounded-xl bg-raised px-4 py-3 text-sm">
            Jadwal otomatis sedang dimatikan di server. Anda tetap bisa
            menjalankannya dari sini.
          </p>
        )}
        <ul className="flex flex-col gap-3">
          {query.data.jobs.map((job) => (
            <Schedule key={job.name} job={job} />
          ))}
        </ul>
      </section>
    </div>
  );
}

function EscalationForm({ days }: { days: number }) {
  const queryClient = useQueryClient();
  const {
    register,
    handleSubmit,
    formState: { errors, isDirty },
  } = useForm<AutomationUpdateInput>({
    resolver: zodResolver(automationUpdateSchema),
    values: { escalate_days: days },
  });
  const mutation = useMutation({
    mutationFn: (values: AutomationUpdateInput) =>
      unwrap(api.api.automation.$patch({ json: values })),
    onSuccess: (saved: AutomationView) => {
      queryClient.setQueryData(queryKeys.automation, saved);
      toast.success("Ambang eskalasi disimpan.");
    },
    onError: toastApiError,
  });
  const error = errors.escalate_days?.message;

  return (
    <form
      className="flex flex-col gap-2"
      noValidate
      onSubmit={handleSubmit((values) => mutation.mutate(values))}
    >
      <label className="font-medium text-sm" htmlFor="escalate-days">
        Teruskan ke atasan setelah (hari)
      </label>
      <div className="flex items-center gap-2">
        <Input
          id="escalate-days"
          type="number"
          inputMode="numeric"
          min={1}
          max={ESCALATE_DAYS_MAX}
          className="w-32"
          aria-invalid={Boolean(error)}
          aria-describedby="escalate-days-hint"
          {...register("escalate_days", { valueAsNumber: true })}
        />
        <Button type="submit" disabled={!isDirty || mutation.isPending}>
          Simpan
        </Button>
      </div>
      {error ? <p className="text-destructive text-xs">{error}</p> : null}
      <p id="escalate-days-hint" className="text-muted-foreground text-sm">
        Pengingat yang tidak ditindak selama ini diteruskan ke atasan langsung,
        satu kali.
      </p>
    </form>
  );
}

function Schedule({ job }: { job: AutomationView["jobs"][number] }) {
  const queryClient = useQueryClient();
  const { title, schedule } = JOB_INFO[job.name];
  const run = useMutation({
    mutationFn: () =>
      unwrap(api.api.automation.run.$post({ json: { job: job.name } })),
    onSuccess: async ({ created }) => {
      toast.success(jobResultText(job.name, formatNumber(created)));
      await queryClient.invalidateQueries({
        queryKey: queryKeys.notifications.all,
      });
      await queryClient.invalidateQueries({ queryKey: queryKeys.automation });
    },
    onError: toastApiError,
  });

  return (
    <li className="flex flex-col gap-2 rounded-xl bg-raised p-4">
      <div>
        <h3 className="font-medium text-sm">{title}</h3>
        <p className="text-muted-foreground text-sm">{schedule}</p>
      </div>
      <p className="text-sm">{lastRunText(job.last)}</p>
      <Button
        variant="outline"
        size="sm"
        className="self-start border-border"
        aria-label={`Jalankan sekarang: ${title}`}
        disabled={run.isPending}
        onClick={() => run.mutate()}
      >
        <Play />
        {run.isPending ? "Menjalankan..." : "Jalankan sekarang"}
      </Button>
    </li>
  );
}
