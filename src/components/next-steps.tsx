import { PanelAvatar } from "@/components/panel-patterns";
import { RadarAiMark } from "./radar-ai-mark";
// Next step: AI menyarankan langkah, pengguna yang memutuskan. Membuka form
// Calendar atau Gmail tidak mengirim apa pun; hanya tombol Simpan dan Kirim
// komentar yang mencatat sesuatu di RADAR.

import { todayJakarta } from "@shared/dates";
import { formatTanggal } from "@shared/format";
import { COMMENT_MAX } from "@shared/schemas/project-comment";
import type { NextStep, NextStepDeal, SavedStep } from "@shared/types";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useRouteContext } from "@tanstack/react-router";
import {
  CalendarPlus,
  Check,
  ListTodo,
  Loader2,
  type LucideIcon,
  Mail,
  MessageSquare,
} from "lucide-react";
import { type ReactNode, useId, useState } from "react";
import { IconAction } from "@/components/icon-action";
import { QueryError } from "@/components/query-error";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/ui/collapsible";
import { Label } from "@/components/ui/label";
import { LoadingBlock, Skeleton } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";
import { api } from "@/lib/api";
import { errorMessage, unwrap } from "@/lib/api-error";
import { refreshProjectData } from "@/lib/intelligence";
import {
  CONTACT_LABELS,
  calendarUrl,
  generateNextSteps,
  mailUrl,
  type NextStepSource,
  nextStepsQueryOptions,
} from "@/lib/next-steps";
import { createComment } from "@/lib/project-activity";
import { queryKeys } from "@/lib/query-keys";
import { cn } from "@/lib/utils";

const KINDS: Record<NextStep["kind"], { label: string; icon: LucideIcon }> = {
  meeting: { label: "Meeting", icon: CalendarPlus },
  message: { label: "Pesan", icon: Mail },
  task: { label: "Tugas", icon: ListTodo },
};

/** Hasil aksi terakhir, ditampilkan di atas daftar. */
type Notice = { saved: string } | { dismissed: string };

/** Data dan tombol untuk satu tempat Next step ditampilkan. */
export function useNextSteps(source: NextStepSource) {
  const queryClient = useQueryClient();
  const [notice, setNotice] = useState<Notice | null>(null);
  const options = nextStepsQueryOptions(source);
  const query = useQuery(options);
  const generate = useMutation({
    mutationFn: () => generateNextSteps(source),
    onMutate: () => setNotice(null),
    onSuccess: (data) => {
      queryClient.setQueryData(options.queryKey, data);
      // Deal yang sama bisa tampil juga di panel deal atau dashboard.
      return queryClient.invalidateQueries({
        queryKey: queryKeys.projects.allNextSteps,
        refetchType: "none",
      });
    },
  });
  return { source, query, generate, notice, setNotice };
}
type State = ReturnType<typeof useNextSteps>;

export function GenerateButton({
  state: { query, generate },
  compact = false,
  secondary = false,
  size = "sm",
}: {
  state: State;
  compact?: boolean;
  secondary?: boolean;
  size?: "sm" | "default";
}) {
  const again = Boolean(query.data?.items.length);
  const label = generate.isPending
    ? "Menyiapkan saran…"
    : again
      ? "Buat ulang saran AI"
      : "Buat saran AI";
  if (compact)
    return (
      <IconAction
        label={label}
        variant="outline"
        disabled={generate.isPending || query.isPending}
        onClick={() => generate.mutate()}
      >
        {generate.isPending ? (
          <Loader2 className="motion-safe:animate-spin" />
        ) : (
          <ListTodo />
        )}
      </IconAction>
    );
  return (
    <Button
      size={size}
      variant={secondary || again ? "outline" : "default"}
      disabled={generate.isPending || query.isPending}
      onClick={() => generate.mutate()}
    >
      {generate.isPending ? (
        <Loader2 className="motion-safe:animate-spin" />
      ) : (
        <RadarAiMark className="size-5" />
      )}
      {label}
    </Button>
  );
}

/** Daftar saran dan tindak lanjut yang tersimpan. `onOpenDeal` hanya untuk daftar banyak deal. */
export function NextStepsBody({
  state: { source, query, generate, notice, setNotice },
  onOpenDeal,
  wide = false,
}: {
  state: State;
  onOpenDeal?: (id: string) => void;
  /** Dua kolom di layar lebar. */
  wide?: boolean;
}) {
  const undo = useDismiss(() => setNotice(null));
  if (query.isPending)
    return wide ? null : (
      <LoadingBlock label="Memuat saran tindak lanjut…">
        <Skeleton className="h-24 rounded-xl" />
      </LoadingBlock>
    );
  if (query.isError) {
    return (
      <QueryError error={query.error} onRetry={() => void query.refetch()} />
    );
  }
  if (
    (wide || "project" in source) &&
    !query.data.items.length &&
    !query.data.saved.length &&
    !notice &&
    generate.isIdle
  )
    return null;
  const dismissed =
    notice && "dismissed" in notice ? notice.dismissed : undefined;
  const steps = query.data.items.filter((item) => item.id !== dismissed);
  const status = generate.isPending
    ? "RADAR AI sedang menyiapkan saran berdasarkan data deal."
    : notice && "saved" in notice
      ? notice.saved
      : null;
  return (
    <div className="flex min-w-0 flex-col gap-3">
      <p
        role="status"
        className={cn(
          "text-sm",
          status ? "rounded-xl bg-raised px-4 py-2" : "sr-only",
        )}
      >
        {status}
      </p>
      {generate.isError && !generate.isPending ? (
        <Alert variant="destructive">
          <AlertDescription>{errorMessage(generate.error)}</AlertDescription>
        </Alert>
      ) : null}
      {dismissed ? (
        <div
          role="status"
          className="flex items-center justify-between gap-3 rounded-xl bg-raised px-4 py-2 text-sm"
        >
          Saran diabaikan.
          <Button
            size="sm"
            variant="ghost"
            disabled={undo.isPending}
            onClick={() => undo.mutate({ id: dismissed, dismissed: false })}
          >
            Urungkan
          </Button>
        </div>
      ) : null}
      {steps.length > 0 ? (
        <ul
          aria-busy={generate.isPending}
          className={cn(
            "grid",
            wide ? "gap-3 @3xl/dashboard:grid-cols-2" : "gap-4",
            generate.isPending && "opacity-60",
          )}
        >
          {steps.map((step) => (
            <StepCard
              key={step.id}
              wide={wide}
              step={step}
              onOpenDeal={onOpenDeal}
              onNotice={setNotice}
            />
          ))}
        </ul>
      ) : generate.isPending ? (
        <Skeleton className="h-32 rounded-xl" />
      ) : dismissed ||
        ((wide || "project" in source) && !generate.isSuccess) ? null : (
        <p className="text-muted-foreground text-sm leading-relaxed">
          {generate.isSuccess
            ? generate.data.checked === 0
              ? "Tidak ada deal yang perlu ditindaklanjuti saat ini."
              : "RADAR AI tidak menemukan tindak lanjut yang mendesak."
            : "Pilih “Buat saran AI” untuk melihat hingga 5 deal yang perlu ditindaklanjuti."}
        </p>
      )}
      <SavedList items={query.data.saved} onOpenDeal={onOpenDeal} />
    </div>
  );
}

/** Next step di dalam panel atau lembar samping. */
export function NextStepsSection({ projectId }: { projectId: string }) {
  const id = useId();
  const state = useNextSteps({ project: projectId });
  return (
    <section aria-labelledby={id} className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 id={id} className="font-semibold text-base">
          Tindak Lanjut
        </h3>
        <GenerateButton state={state} secondary />
      </div>
      <NextStepsBody state={state} />
    </section>
  );
}

function useDismiss(onSuccess: () => void) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, dismissed }: { id: string; dismissed: boolean }) =>
      unwrap(
        api.api["next-steps"][":id"].$put({
          param: { id },
          json: { dismissed },
        }),
      ),
    // Di sini, bukan di `mutate`: kartunya sudah hilang setelah data dimuat ulang.
    onSuccess,
    onSettled: () =>
      queryClient.invalidateQueries({
        queryKey: queryKeys.projects.allNextSteps,
      }),
  });
}

/** Menyimpan mengubah deal, daftar tindak lanjut, dan lonceng. */
function useRefresh() {
  const queryClient = useQueryClient();
  return () =>
    Promise.all([
      refreshProjectData(queryClient),
      queryClient.invalidateQueries({ queryKey: queryKeys.notifications.all }),
    ]);
}

function DealLink({
  deal,
  onOpen,
}: {
  deal: NextStepDeal;
  onOpen: (id: string) => void;
}) {
  return (
    <Button
      variant="link"
      size="sm"
      className="h-auto min-w-0 justify-start whitespace-normal p-0 text-left"
      onClick={() => onOpen(deal.id)}
    >
      {deal.customer}
      {deal.products.length > 0 && ` (${deal.products.join(", ")})`}
    </Button>
  );
}

function StepCard({
  wide,
  step,
  onOpenDeal,
  onNotice,
}: {
  wide: boolean;
  step: NextStep;
  onOpenDeal?: (id: string) => void;
  onNotice: (notice: Notice) => void;
}) {
  const { me } = useRouteContext({ from: "/_authed" });
  const refresh = useRefresh();
  const dismiss = useDismiss(() => onNotice({ dismissed: step.id }));
  const [commenting, setCommenting] = useState(false);
  const save = useMutation({
    mutationFn: () =>
      unwrap(
        api.api["next-steps"][":id"].save.$post({
          param: { id: step.id },
          json: {
            summary: step.title,
            assignee: me.actor.fullName,
            deadline: step.due,
            deadline_time: step.due_time,
          },
        }),
      ),
    onSuccess: () => {
      onNotice({
        saved: `Tindak lanjut berhasil disimpan. Anda akan menerima pengingat mulai ${formatTanggal(step.due)}.`,
      });
      return refresh();
    },
  });
  const { label, icon: Icon } = KINDS[step.kind];
  const { contact } = step;
  const busy = save.isPending || dismiss.isPending;
  const error = save.error ?? dismiss.error;
  const colleague =
    step.kind === "message" && contact?.type === "colleague" && contact.id
      ? { id: contact.id, name: contact.name }
      : null;
  return (
    <li
      className={cn(
        "relative flex min-w-0 flex-col gap-3 text-sm [overflow-wrap:anywhere]",
        wide ? "rounded-xl bg-raised p-4" : "pl-11",
      )}
    >
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-muted-foreground text-xs">
        {wide ? (
          <Badge variant="outline">
            <Icon />
            {label}
          </Badge>
        ) : (
          <>
            <Icon
              aria-hidden
              className="absolute top-0 left-0 size-8 rounded-full bg-primary/10 p-2 text-link"
            />
            <span className="font-semibold text-foreground">{label}</span>
          </>
        )}
        <span className="tabular-nums">
          {formatTanggal(step.due)}
          {step.due_time ? ` pukul ${step.due_time} WIB` : ""}
        </span>
        {step.outdated ? <span>Dibuat sebelum deal ini berubah</span> : null}
      </div>
      <div className="flex flex-col gap-1">
        <p className={wide ? "font-medium" : "text-sm font-semibold"}>
          {step.title}
        </p>
        <p className="text-muted-foreground">{step.reason}</p>
        {onOpenDeal ? <DealLink deal={step.deal} onOpen={onOpenDeal} /> : null}
      </div>
      {contact ? (
        <p className="text-muted-foreground text-xs">
          {CONTACT_LABELS[contact.type]}: {contact.name}
          {contact.type === "sales" && !contact.email
            ? " (email belum diisi admin)"
            : ""}
        </p>
      ) : null}
      {commenting && colleague ? (
        <CommentForm
          step={step}
          colleague={colleague}
          onClose={() => setCommenting(false)}
        />
      ) : (
        <>
          {step.message ? <MessagePreview text={step.message} /> : null}
          {error ? (
            <p role="alert" className="text-destructive">
              {errorMessage(error)}
            </p>
          ) : null}
          <div className="mt-auto flex flex-wrap gap-2">
            {colleague ? (
              <Button size="sm" onClick={() => setCommenting(true)}>
                <MessageSquare />
                Kirim komentar
              </Button>
            ) : step.kind === "meeting" ? (
              <ExternalAction href={calendarUrl(step, me.actor.email)}>
                <CalendarPlus />
                Jadwalkan meeting
              </ExternalAction>
            ) : step.kind === "message" ? (
              <ExternalAction href={mailUrl(step, me.actor.email)}>
                <Mail />
                Tulis email
              </ExternalAction>
            ) : null}
            {step.deal.can_edit ? (
              <Button
                size="sm"
                variant={step.kind === "task" ? "default" : "outline"}
                disabled={busy}
                onClick={() => save.mutate()}
              >
                {save.isPending ? "Menyimpan…" : "Simpan tindak lanjut"}
              </Button>
            ) : null}
            <Button
              size="sm"
              variant="ghost"
              disabled={busy}
              onClick={() => dismiss.mutate({ id: step.id, dismissed: true })}
            >
              Abaikan
            </Button>
          </div>
        </>
      )}
    </li>
  );
}

function ExternalAction({
  href,
  children,
}: {
  href: string;
  children: ReactNode;
}) {
  return (
    <Button asChild size="sm">
      <a href={href} target="_blank" rel="noopener noreferrer">
        {children}
        <span className="sr-only">(buka tab baru)</span>
      </a>
    </Button>
  );
}

function MessagePreview({ text }: { text: string }) {
  const [open, setOpen] = useState(false);
  return (
    <Collapsible open={open} onOpenChange={setOpen}>
      <CollapsibleTrigger asChild>
        <Button variant="link" size="sm" className="h-auto p-0">
          {open ? "Sembunyikan isi pesan" : "Lihat isi pesan"}
        </Button>
      </CollapsibleTrigger>
      <CollapsibleContent className="mt-2 flex flex-col items-start gap-2">
        <p className="w-full whitespace-pre-wrap rounded-lg bg-raised p-3">
          {text}
        </p>
        <CopyButton text={text} />
      </CollapsibleContent>
    </Collapsible>
  );
}

function CopyButton({ text }: { text: string }) {
  const copy = useMutation({
    mutationFn: () => navigator.clipboard.writeText(text),
  });
  return (
    <Button size="sm" variant="ghost" onClick={() => copy.mutate()}>
      {copy.isSuccess ? <Check /> : null}
      {copy.isError
        ? "Coba salin lagi"
        : copy.isSuccess
          ? "Pesan disalin"
          : "Salin pesan"}
    </Button>
  );
}

/** Pesan ke rekan dikirim sebagai komentar deal, jadi muncul di loncengnya. */
function CommentForm({
  step,
  colleague,
  onClose,
}: {
  step: NextStep;
  colleague: { id: string; name: string };
  onClose: () => void;
}) {
  const id = useId();
  const refresh = useRefresh();
  const [text, setText] = useState(step.message ?? step.title);
  const body = `@{${colleague.id}} ${text.trim()}`;
  const send = useMutation({
    mutationFn: () => createComment(step.deal.id, { body }),
    onSuccess: refresh,
  });
  if (send.isSuccess) {
    return (
      <div
        role="status"
        className="flex items-center justify-between gap-3 rounded-lg bg-raised px-3 py-2"
      >
        Komentar untuk {colleague.name} berhasil dikirim.
        <Button size="sm" variant="ghost" onClick={onClose}>
          Tutup
        </Button>
      </div>
    );
  }
  return (
    <form
      className="flex flex-col gap-2"
      onSubmit={(event) => {
        event.preventDefault();
        send.mutate();
      }}
    >
      <Label htmlFor={id}>Komentar untuk {colleague.name}</Label>
      <Textarea
        id={id}
        autoFocus
        value={text}
        disabled={send.isPending}
        onChange={(event) => setText(event.target.value)}
      />
      {send.isError ? (
        <p role="alert" className="text-destructive">
          {errorMessage(send.error)}
        </p>
      ) : body.length > COMMENT_MAX ? (
        <p role="alert" className="text-destructive">
          Kurangi komentar sebanyak{" "}
          {(body.length - COMMENT_MAX).toLocaleString("id-ID")} karakter.
        </p>
      ) : null}
      <div className="flex flex-wrap gap-2">
        <Button
          type="submit"
          size="sm"
          disabled={send.isPending || !text.trim() || body.length > COMMENT_MAX}
        >
          {send.isPending ? "Mengirim…" : "Kirim komentar"}
        </Button>
        <Button
          type="button"
          size="sm"
          variant="ghost"
          disabled={send.isPending}
          onClick={onClose}
        >
          Batal
        </Button>
      </div>
    </form>
  );
}

function SavedList({
  items,
  onOpenDeal,
}: {
  items: SavedStep[];
  onOpenDeal?: (id: string) => void;
}) {
  const id = useId();
  if (items.length === 0) return null;
  return (
    <section aria-labelledby={id}>
      <h4 id={id} className="text-muted-foreground text-xs">
        Tindak Lanjut Terbuka
      </h4>
      <ul className="space-y-1">
        {items.map((item) => (
          <SavedRow
            key={`${item.id}:${item.version}`}
            item={item}
            onOpenDeal={onOpenDeal}
          />
        ))}
      </ul>
    </section>
  );
}

function SavedRow({
  item,
  onOpenDeal,
}: {
  item: SavedStep;
  onOpenDeal?: (id: string) => void;
}) {
  const refresh = useRefresh();
  const finish = useMutation({
    mutationFn: () =>
      unwrap(
        api.api.intelligence.record({
          param: { id: item.id },
          json: {
            summary: item.summary,
            assignee: item.assignee,
            deadline: item.deadline,
            deadline_time: item.deadline_time,
            status: "resolved",
            version: item.version,
          },
        }),
      ),
    onSettled: refresh,
  });
  const late = item.deadline !== null && item.deadline < todayJakarta();
  return (
    <li className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 py-3 text-sm [overflow-wrap:anywhere]">
      <div className="flex min-w-0 flex-1 basis-48 items-start gap-3">
        {item.assignee && <PanelAvatar name={item.assignee} />}
        <div className="min-w-0 flex-1 space-y-1">
          <p className="line-clamp-3 font-medium leading-relaxed">
            {item.summary}
          </p>
          {onOpenDeal ? (
            <DealLink deal={item.deal} onOpen={onOpenDeal} />
          ) : null}
          <p className="flex flex-wrap gap-x-3 text-muted-foreground text-xs tabular-nums">
            <span>{item.assignee ?? "Belum ditugaskan"}</span>
            <span>
              {item.deadline
                ? `Tenggat ${formatTanggal(item.deadline)}${item.deadline_time ? ` pukul ${item.deadline_time} WIB` : ""}`
                : "Tanpa tenggat"}
            </span>
            {late && <span className="text-destructive">Terlambat</span>}
          </p>
          {finish.isError ? (
            <p role="alert" className="text-destructive text-xs">
              {errorMessage(finish.error)}
            </p>
          ) : null}
        </div>
      </div>
      {item.can_edit ? (
        <Button
          size="sm"
          variant="outline"
          disabled={finish.isPending}
          aria-label={`Tandai selesai: ${item.summary}`}
          onClick={() => finish.mutate()}
        >
          {finish.isPending ? "Menyimpan…" : "Tandai selesai"}
        </Button>
      ) : null}
    </li>
  );
}
