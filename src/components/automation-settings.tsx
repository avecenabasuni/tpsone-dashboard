import { zodResolver } from "@hookform/resolvers/zod";
import { formatNumber } from "@shared/format";
import {
  AUTOMATION_JOBS,
  AUTOSCAN_USD_MAX,
  type AutomationJob,
  type AutomationUpdateInput,
  automationUpdateSchema,
  ESCALATE_DAYS_MAX,
} from "@shared/schemas/notification";
import type { AutomationView } from "@shared/types";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Mail, Play } from "lucide-react";
import { useForm } from "react-hook-form";
import { toast } from "sonner";
import { QueryError } from "@/components/query-error";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { LoadingBlock, Skeleton } from "@/components/ui/skeleton";
import { api } from "@/lib/api";
import { toastApiError, unwrap } from "@/lib/api-error";
import {
  backupStatusText,
  emailStatusText,
  jobResultText,
  lastRunText,
} from "@/lib/notification-text";
import { automationQueryOptions } from "@/lib/notifications";
import { queryKeys } from "@/lib/query-keys";

type JobName = AutomationView["jobs"][number]["name"];
const JOB_INFO: Record<JobName, { title: string; schedule: string }> = {
  reminders: {
    title: "Pengingat Harian",
    schedule:
      "Setiap hari pukul 07.00 WIB. Memeriksa deal dan sertifikat, lalu meneruskan yang dibiarkan ke atasan.",
  },
  digest: {
    title: "Ringkasan Mingguan",
    schedule: "Setiap Senin pukul 07.30 WIB. Satu ringkasan per orang.",
  },
  scan: {
    title: "Pindai Google",
    schedule:
      "Setiap malam pukul 02.00 sampai 06.30 WIB, hanya untuk pengguna yang mengaktifkannya di Update Inbox.",
  },
};

/** Ambang eskalasi dan jadwal otomatis. Hanya admin. */
export function AutomationSettings() {
  const query = useQuery(automationQueryOptions);

  if (query.isPending) {
    return (
      <LoadingBlock label="Memuat pengaturan otomatisasi…">
        <Skeleton className="h-72 w-full rounded-xl" />
      </LoadingBlock>
    );
  }
  if (query.isError) {
    return (
      <QueryError error={query.error} onRetry={() => void query.refetch()} />
    );
  }
  return (
    <div className="flex w-full flex-col gap-6">
      <h2 className="font-semibold text-lg">Otomasi Organisasi</h2>
      <LimitForm
        name="escalate_days"
        label="Teruskan ke atasan setelah (hari)"
        hint="Pengingat yang tidak ditindak selama ini diteruskan ke atasan langsung, satu kali."
        value={query.data.escalate_days}
        min={1}
        max={ESCALATE_DAYS_MAX}
      />
      <LimitForm
        name="autoscan_daily_usd"
        label="Batas Biaya AI Pindai Google (USD per hari)"
        hint="Berlaku untuk semua pengguna. Pindai malam berhenti begitu batas ini tercapai dan dilanjutkan malam berikutnya. Isi 0 untuk menghentikannya."
        value={query.data.autoscan_daily_usd}
        min={0}
        max={AUTOSCAN_USD_MAX}
        step={0.5}
      />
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
      <EmailStatus email={query.data.email} />
      <section
        aria-labelledby="backup"
        className={
          query.data.backup.state === "failed" ||
          query.data.backup.state === "late"
            ? "order-first flex flex-col gap-3 text-destructive"
            : "flex flex-col gap-3"
        }
      >
        <h2 id="backup" className="font-medium">
          Backup Database
        </h2>
        <p className="rounded-xl bg-raised p-4 text-sm">
          {backupStatusText(query.data.backup)}
        </p>
      </section>
    </div>
  );
}

type LimitProps = {
  name: keyof AutomationUpdateInput;
  label: string;
  hint: string;
  value: number;
  min: number;
  max: number;
  step?: number;
};

/** Satu angka yang disimpan sendiri, tanpa mengirim angka lainnya. */
function LimitForm({ name, label, hint, value, min, max, step }: LimitProps) {
  const queryClient = useQueryClient();
  const {
    register,
    handleSubmit,
    formState: { errors, isDirty },
  } = useForm<AutomationUpdateInput>({
    resolver: zodResolver(automationUpdateSchema),
    values: { [name]: value },
  });
  const mutation = useMutation({
    mutationFn: (values: AutomationUpdateInput) =>
      unwrap(api.api.automation.$patch({ json: values })),
    onSuccess: (saved: AutomationView) => {
      queryClient.setQueryData(queryKeys.automation, saved);
      toast.success("Pengaturan disimpan.");
    },
    onError: toastApiError,
  });
  const error = errors[name]?.message;

  return (
    <form
      className="flex flex-col gap-2"
      noValidate
      onSubmit={handleSubmit((values) => mutation.mutate(values))}
    >
      <label className="font-medium text-sm" htmlFor={name}>
        {label}
      </label>
      <div className="flex flex-wrap items-center gap-2">
        <Input
          id={name}
          type="number"
          inputMode={step ? "decimal" : "numeric"}
          min={min}
          max={max}
          step={step}
          className="w-32"
          aria-invalid={Boolean(error)}
          aria-describedby={
            error ? `${name}-hint ${name}-error` : `${name}-hint`
          }
          {...register(name, { valueAsNumber: true })}
        />
        <Button
          type="submit"
          aria-busy={mutation.isPending}
          disabled={!isDirty || mutation.isPending}
        >
          {mutation.isPending
            ? "Menyimpan…"
            : name === "escalate_days"
              ? "Simpan tenggat"
              : "Simpan batas biaya"}
        </Button>
      </div>
      {error ? (
        <p
          id={`${name}-error`}
          role="alert"
          className="text-destructive text-xs"
        >
          {error}
        </p>
      ) : null}
      <p id={`${name}-hint`} className="text-muted-foreground text-sm">
        {hint}
      </p>
    </form>
  );
}

const isRunnable = (name: JobName): name is AutomationJob =>
  AUTOMATION_JOBS.some((job) => job === name);

function Schedule({ job }: { job: AutomationView["jobs"][number] }) {
  const { title, schedule } = JOB_INFO[job.name];

  return (
    <li className="flex flex-col gap-2 rounded-xl bg-raised p-4">
      <div>
        <h3 className="font-medium text-sm">{title}</h3>
        <p className="text-muted-foreground text-sm">{schedule}</p>
      </div>
      <p className="text-sm">{lastRunText(job.last)}</p>
      {isRunnable(job.name) ? <RunButton job={job.name} /> : null}
    </li>
  );
}

function RunButton({ job }: { job: AutomationJob }) {
  const queryClient = useQueryClient();
  const run = useMutation({
    mutationFn: () => unwrap(api.api.automation.run.$post({ json: { job } })),
    onSuccess: async ({ created }) => {
      toast.success(jobResultText(job, formatNumber(created)));
      await Promise.all([
        queryClient.invalidateQueries({
          queryKey: queryKeys.notifications.all,
        }),
        queryClient.invalidateQueries({ queryKey: queryKeys.automation }),
      ]);
    },
    onError: toastApiError,
  });

  return (
    <Button
      variant="outline"
      size="sm"
      className="self-start border-border"
      aria-label={`Jalankan sekarang: ${JOB_INFO[job].title}`}
      aria-busy={run.isPending}
      disabled={run.isPending}
      onClick={() => run.mutate()}
    >
      <Play />
      {run.isPending ? "Menjalankan…" : "Jalankan sekarang"}
    </Button>
  );
}

function EmailStatus({ email }: { email: AutomationView["email"] }) {
  const test = useMutation({
    mutationFn: () => unwrap(api.api.automation["test-email"].$post()),
    onSuccess: () =>
      toast.success("Email percobaan dikirim ke alamat email Anda."),
    onError: toastApiError,
  });

  return (
    <section
      aria-labelledby="email-status"
      className={
        email.failed
          ? "order-first flex flex-col gap-3 text-destructive"
          : "flex flex-col gap-3"
      }
    >
      <h2 id="email-status" className="font-medium">
        Email
      </h2>
      <div className="flex flex-col gap-2 rounded-xl bg-raised p-4">
        <p className="text-sm">{emailStatusText(email)}</p>
        {email.configured ? (
          <Button
            variant="outline"
            size="sm"
            className="self-start border-border"
            aria-busy={test.isPending}
            disabled={test.isPending}
            onClick={() => test.mutate()}
          >
            <Mail />
            {test.isPending ? "Mengirim…" : "Kirim email percobaan"}
          </Button>
        ) : null}
      </div>
    </section>
  );
}
