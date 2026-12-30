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
import { useId, useState } from "react";
import { useForm } from "react-hook-form";
import { toast } from "sonner";
import { QueryError } from "@/components/query-error";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { LoadingBlock, Skeleton } from "@/components/ui/skeleton";
import { api } from "@/lib/api";
import { toastApiError, unwrap } from "@/lib/api-error";
import { externalToolsEnabled } from "@/lib/external-tools";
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
      "Setiap hari pukul 07.00 WIB. RADAR memeriksa deal, kontrak, dan sertifikat yang perlu ditindaklanjuti.",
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

const actionRow =
  "grid min-w-0 items-center gap-x-6 gap-y-2 @xl:grid-cols-[minmax(0,1fr)_13rem]";
const actionButton = "w-full @sm:w-52 @sm:justify-self-end";

/** Ambang eskalasi dan jadwal otomatis. Hanya admin. */
export function AutomationSettings() {
  const query = useQuery(automationQueryOptions);

  if (query.isPending) {
    return (
      <LoadingBlock label="Memuat pengaturan otomasi…">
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
    <Card className="@container w-full min-w-0 px-(--panel-space)">
      <header className="order-first grid gap-1">
        <h2 className="font-semibold text-lg">Otomasi Organisasi</h2>
        <p className="text-xs text-muted-foreground">
          Pengaturan ini berlaku untuk semua tim. Simpan setiap perubahan secara
          terpisah.
        </p>
      </header>
      <div className="grid gap-4">
        <LimitForm
          name="escalate_days"
          label="Tenggat Eskalasi"
          hint="Jika belum ada tindak lanjut setelah tenggat, RADAR meneruskan pengingat satu kali ke atasan langsung."
          value={query.data.escalate_days}
          min={1}
          max={ESCALATE_DAYS_MAX}
        />
        {externalToolsEnabled && (
          <LimitForm
            name="autoscan_daily_usd"
            label="Batas Biaya AI untuk Pindai Google"
            hint="Jika biaya mencapai batas harian, pemindaian dilanjutkan malam berikutnya. Isi 0 untuk menonaktifkan pemindaian otomatis."
            value={query.data.autoscan_daily_usd}
            min={0}
            max={AUTOSCAN_USD_MAX}
            step={0.5}
          />
        )}
      </div>
      <RenewalSchedule
        key={query.data.renewal_days.join()}
        data={query.data}
        refreshing={query.isFetching}
        refresh={() => void query.refetch()}
      />
      <section aria-labelledby="schedules" className="grid gap-3">
        <h3 id="schedules" className="font-semibold text-base">
          Jadwal Otomasi
        </h3>
        {query.data.enabled ? null : (
          <p className="text-xs text-muted-foreground">
            Jadwal otomatis dinonaktifkan di server. Anda tetap bisa menjalankan
            tugas secara manual.
          </p>
        )}
        <ul className="grid gap-4">
          {query.data.jobs
            .filter((job) => externalToolsEnabled || job.name !== "scan")
            .map((job) => (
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
            ? "-order-1 grid gap-1 text-destructive"
            : "grid gap-1"
        }
      >
        <h3 id="backup" className="font-semibold">
          Backup Database
        </h3>
        <p className="text-xs text-muted-foreground in-[.text-destructive]:text-destructive">
          {backupStatusText(query.data.backup)}
        </p>
      </section>
    </Card>
  );
}

function RenewalSchedule({
  data,
  refreshing,
  refresh,
}: {
  data: AutomationView;
  refreshing: boolean;
  refresh: () => void;
}) {
  const client = useQueryClient();
  const [days, setDays] = useState(data.renewal_days);
  const scheduleId = useId();
  const save = useMutation({
    mutationFn: () =>
      unwrap(
        api.api.automation.$patch({
          json: { renewal_days: days as (120 | 90 | 60 | 30)[] },
        }),
      ),
    onSuccess: (saved: AutomationView) => {
      client.setQueryData(queryKeys.automation, saved);
      void client.invalidateQueries({ queryKey: queryKeys.renewals.all });
      void client.invalidateQueries({ queryKey: queryKeys.notifications.all });
      toast.success("Jadwal pengingat kontrak disimpan.");
    },
    onError: toastApiError,
  });
  const changed = days.join() !== data.renewal_days.join();
  return (
    <fieldset className="grid min-w-0 gap-4" disabled={save.isPending}>
      <legend className="mb-3 font-semibold text-base">
        Pengingat Kontrak
      </legend>
      <div className={actionRow}>
        <div className="grid min-w-0 gap-1">
          <p className="font-semibold text-sm">Waktu Pengingat</p>
          <p className="text-xs text-muted-foreground">
            Pilih kapan PIC diingatkan sebelum kontrak berakhir. PS menerima
            semua pengingat yang dipilih, TPS mulai H-90, dan Marketing mulai
            H-60.
          </p>
          <div className="grid grid-cols-2 gap-x-4 @sm:flex @sm:flex-wrap">
            {[120, 90, 60, 30].map((day) => (
              <label
                key={day}
                htmlFor={`${scheduleId}-${day}`}
                className="inline-flex items-center gap-2 min-h-11 text-sm cursor-pointer"
              >
                <Checkbox
                  id={`${scheduleId}-${day}`}
                  checked={days.includes(day)}
                  onCheckedChange={(on) =>
                    setDays((previous) =>
                      on
                        ? [...previous, day].sort((a, b) => b - a)
                        : previous.filter((d) => d !== day),
                    )
                  }
                />
                H-{day}
              </label>
            ))}
          </div>
          <p className="text-xs text-muted-foreground" aria-live="polite">
            {!days.length
              ? "Jika disimpan, semua pengingat dan eskalasi kontrak akan dinonaktifkan."
              : days.includes(30)
                ? "Mulai H-30, RADAR meneruskan pengingat ke atasan PS jika tenggat eskalasi terlewati dan belum ada deal terkait."
                : "Pilih H-30 untuk mengaktifkan eskalasi ke atasan PS."}
          </p>
        </div>
        <Button
          className={actionButton}
          disabled={!changed || save.isPending || refreshing}
          onClick={() => save.mutate()}
        >
          {save.isPending ? "Menyimpan…" : "Simpan jadwal"}
        </Button>
      </div>
      <div className={actionRow}>
        <div className="grid gap-1">
          <p className="font-semibold text-sm">Simulasi Hari Ini</p>
          <p className="text-xs text-muted-foreground" aria-live="polite">
            Jadwal tersimpan mencakup{" "}
            {formatNumber(data.renewal_preview.services)} layanan dan{" "}
            {formatNumber(data.renewal_preview.new)} notifikasi PIC baru.
            Simulasi tidak mengirim pesan.
          </p>
        </div>
        <Button
          className={actionButton}
          variant="outline"
          disabled={changed || refreshing}
          onClick={refresh}
        >
          {refreshing ? "Memuat…" : "Perbarui simulasi"}
        </Button>
      </div>
    </fieldset>
  );
}

type LimitProps = {
  name: Exclude<keyof AutomationUpdateInput, "renewal_days">;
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
      className="grid items-center gap-x-6 gap-y-2 @2xl:grid-cols-[minmax(0,1fr)_auto]"
      noValidate
      onSubmit={handleSubmit((values) => mutation.mutate(values))}
    >
      <div className="grid gap-1">
        <label className="font-semibold text-sm" htmlFor={name}>
          {label}
          <span className="sr-only">
            {" "}
            ({name === "escalate_days" ? "hari" : "USD per hari"})
          </span>
        </label>
        <p id={`${name}-hint`} className="text-muted-foreground text-xs">
          {hint}
        </p>
      </div>
      <div className="grid gap-2 @sm:grid-cols-[minmax(0,1fr)_13rem] @2xl:grid-cols-[10rem_13rem]">
        <div className="relative">
          <Input
            id={name}
            type="number"
            inputMode={step ? "decimal" : "numeric"}
            min={min}
            max={max}
            step={step}
            className={
              name === "escalate_days" ? "w-full pr-14" : "w-full pr-16"
            }
            aria-invalid={Boolean(error)}
            aria-describedby={
              error ? `${name}-hint ${name}-error` : `${name}-hint`
            }
            {...register(name, { valueAsNumber: true })}
          />
          <span
            aria-hidden
            className="pointer-events-none absolute inset-y-0 right-3 flex items-center text-sm text-muted-foreground"
          >
            {name === "escalate_days" ? "hari" : "USD"}
          </span>
        </div>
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
          className="text-destructive text-xs @2xl:col-start-2"
        >
          {error}
        </p>
      ) : null}
    </form>
  );
}

const isRunnable = (name: JobName): name is AutomationJob =>
  AUTOMATION_JOBS.some((job) => job === name);

function Schedule({ job }: { job: AutomationView["jobs"][number] }) {
  const { title, schedule } = JOB_INFO[job.name];

  return (
    <li className={actionRow}>
      <div className="grid gap-1">
        <h4 className="font-semibold text-sm">{title}</h4>
        <p className="text-muted-foreground text-xs">{schedule}</p>
        <p className="text-xs">{lastRunText(job.last)}</p>
      </div>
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
        queryClient.invalidateQueries({ queryKey: queryKeys.renewals.all }),
      ]);
    },
    onError: toastApiError,
  });

  return (
    <Button
      variant="outline"
      size="default"
      className={actionButton}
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
        email.failed ? "-order-1 grid gap-1 text-destructive" : "grid gap-1"
      }
    >
      <div className={actionRow}>
        <div className="grid gap-1">
          <h3 id="email-status" className="font-semibold">
            Email
          </h3>
          <p className="text-xs text-muted-foreground in-[.text-destructive]:text-destructive">
            {emailStatusText(email)}
          </p>
        </div>
        {email.configured ? (
          <Button
            variant="outline"
            size="default"
            className={actionButton}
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
