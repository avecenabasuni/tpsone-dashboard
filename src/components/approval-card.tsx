// Kartu aksi di panel chat: satu komponen untuk semua tool yang butuh
// persetujuan (add_stage, update_project, create_project) dan tool otomatis
// yang diturunkan ke persetujuan (log_activity, add_comment).
//
// Data project add_stage dibaca dari server, bukan dari teks AI. Preview
// update/create dikirim server di `input.preview`; bila tidak ada atau
// bentuknya tidak dikenal, kartu jatuh ke daftar parameter input apa adanya.
// Semua teks dari AI dirender sebagai teks biasa. Alasan dari AI tidak masuk
// ke data project, tapi tetap tersimpan di riwayat chat.

import { formatTanggal } from "@shared/format";
import { STAGE_KEYS, type StageKey, stageOf } from "@shared/stages";
import { useQuery } from "@tanstack/react-query";
import type { ToolUIPart } from "ai";
import { ArrowRight, Ban, Check, Loader2, ShieldCheck, X } from "lucide-react";
import type { ReactNode } from "react";
import { z } from "zod";
import { DealLink } from "@/components/ai/deal-link";
import {
  AUTO_WRITE_TOOLS,
  failureText,
  formatValue,
  type Preview,
  parseOutcome,
  parsePreview,
  projectIdOfInput,
  toolMeta,
  toolNameOf,
} from "@/components/ai/tool-meta";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { ApiError } from "@/lib/api-error";
import { projectDetailQueryOptions } from "@/lib/projects";
import { cn } from "@/lib/utils";

const addStageInputSchema = z.object({
  project_id: z.string().min(1),
  stage: z.enum(STAGE_KEYS),
  date: z.string(),
  reason: z.string().optional(),
});

const KIND_LABELS: Record<string, string> = {
  add_stage: "Usulan stage",
  update_project: "Ubah deal",
  create_project: "Deal baru",
  log_activity: "Catat aktivitas",
  add_comment: "Tambah komentar",
};

const MAX_INPUT_ROWS = 8;

type ActionCardProps = {
  part: ToolUIPart;
  isLastMessage: boolean;
  busy: boolean;
  onRespond: (approved: boolean) => void;
};

export function ActionCard({
  part,
  isLastMessage,
  busy,
  onRespond,
}: ActionCardProps) {
  const name = toolNameOf(part);
  const preview = parsePreview(part.input);
  const kind = KIND_LABELS[name] ?? "Usulan aksi";
  const downgraded =
    AUTO_WRITE_TOOLS.has(name) &&
    (part.state === "approval-requested" ||
      part.state === "approval-responded" ||
      part.state === "output-denied");
  const stage =
    name === "add_stage" ? addStageInputSchema.safeParse(part.input) : null;
  const projectId =
    preview?.project_id ??
    parseOutcome(part.output)?.receipt?.project_id ??
    parseOutcome(part.output)?.project_id ??
    projectIdOfInput(part.input);
  const Icon = toolMeta(name).icon;

  const preparing =
    part.state === "input-streaming" ||
    (name === "add_stage" && stage !== null && !stage.success);

  return (
    <section
      aria-label={kind}
      className="min-w-0 overflow-hidden rounded-xl border border-brand/20 bg-raised text-sm"
    >
      <header className="flex items-center gap-2.5 border-b border-border/60 px-3.5 py-2.5">
        <span className="grid size-7 shrink-0 place-items-center rounded-lg bg-brand/10 text-brand">
          <Icon className="size-4" />
        </span>
        <div className="min-w-0 flex-1">
          <p className="font-medium text-[11px] text-brand uppercase tracking-wide">
            {kind}
          </p>
          <p className="truncate font-medium">
            {preview?.title ?? preview?.customer ?? "Detail aksi"}
          </p>
        </div>
        <StateTag part={part} />
      </header>

      <div className="min-w-0 space-y-3 px-3.5 py-3">
        {downgraded ? (
          <p className="flex items-start gap-2 rounded-lg bg-warning/10 px-2.5 py-2 text-foreground text-xs">
            <ShieldCheck className="mt-0.5 size-3.5 shrink-0 text-warning" />
            Perlu persetujuan karena AI membaca teks tulisan orang lain (email,
            kalender, catatan deal, atau ringkasan aktivitas) di percakapan ini.
          </p>
        ) : null}

        {preparing ? (
          <StatusLine text="Menyiapkan usulan…" pending />
        ) : stage?.success ? (
          <AddStageBody
            input={stage.data}
            showWarnings={part.state === "approval-requested"}
          />
        ) : (
          <PreviewBody preview={preview} input={part.input} />
        )}

        {preparing ? null : (
          <ActionFooter
            part={part}
            projectId={projectId}
            isLastMessage={isLastMessage}
            busy={busy}
            onRespond={onRespond}
          />
        )}
      </div>
    </section>
  );
}

function StateTag({ part }: { part: ToolUIPart }) {
  const outcome = parseOutcome(part.output);
  const base =
    "shrink-0 rounded-full px-2 py-0.5 font-medium text-[11px] leading-4";
  switch (part.state) {
    case "approval-requested":
      return (
        <span className={cn(base, "bg-warning/15 text-foreground")}>
          Menunggu
        </span>
      );
    case "approval-responded":
      return (
        <span className={cn(base, "bg-raised text-muted-foreground")}>
          {part.approval?.approved ? "Diproses" : "Ditolak"}
        </span>
      );
    case "output-available":
      return outcome?.ok === false ? (
        <span className={cn(base, "bg-destructive/10 text-destructive")}>
          Gagal
        </span>
      ) : (
        <span className={cn(base, "bg-positive/15 text-positive")}>
          Tersimpan
        </span>
      );
    case "output-denied":
      return (
        <span className={cn(base, "bg-secondary text-muted-foreground")}>
          Ditolak
        </span>
      );
    case "output-error":
      return (
        <span className={cn(base, "bg-destructive/10 text-destructive")}>
          Gagal
        </span>
      );
    default:
      return null;
  }
}

function PreviewBody({
  preview,
  input,
}: {
  preview: Preview | null;
  input: unknown;
}) {
  if (preview?.changes && preview.changes.length > 0) {
    return (
      <div className="space-y-2">
        {preview.customer ? (
          <KeyValue label="Customer" value={preview.customer} />
        ) : null}
        <ul className="divide-y divide-border/60 rounded-lg border border-border/60">
          {preview.changes.map((change, index) => (
            <li
              // biome-ignore lint/suspicious/noArrayIndexKey: daftar preview statis dari server, label bisa kembar
              key={`${change.field ?? change.label}-${index}`}
              className="min-w-0 space-y-1 px-3 py-2"
            >
              <p className="text-muted-foreground text-xs">{change.label}</p>
              <p className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5 break-words">
                <span className="text-muted-foreground line-through decoration-muted-foreground/50">
                  {formatValue(change.before)}
                </span>
                <ArrowRight
                  aria-label="menjadi"
                  className="size-3.5 shrink-0 text-brand"
                />
                <span className="font-medium">{formatValue(change.after)}</span>
              </p>
            </li>
          ))}
        </ul>
      </div>
    );
  }
  if (preview?.fields && preview.fields.length > 0) {
    return (
      <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-1.5">
        {preview.customer ? (
          <KeyValueRow label="Customer" value={preview.customer} />
        ) : null}
        {preview.fields.map((field, index) => (
          <KeyValueRow
            // biome-ignore lint/suspicious/noArrayIndexKey: daftar preview statis dari server, label bisa kembar
            key={`${field.label}-${index}`}
            label={field.label}
            value={formatValue(field.value)}
          />
        ))}
      </dl>
    );
  }
  return <InputList input={input} />;
}

/** Cadangan saat server belum mengirim preview: parameter skalar apa adanya. */
function InputList({ input }: { input: unknown }) {
  if (typeof input !== "object" || input === null) return null;
  const rows = Object.entries(input as Record<string, unknown>)
    .filter(
      ([key, value]) =>
        key !== "preview" &&
        (typeof value === "string" ||
          typeof value === "number" ||
          typeof value === "boolean"),
    )
    .slice(0, MAX_INPUT_ROWS);
  if (rows.length === 0) return null;
  return (
    <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-1.5">
      {rows.map(([key, value]) => (
        <KeyValueRow
          key={key}
          label={key.replaceAll("_", " ")}
          value={formatValue(value)}
        />
      ))}
    </dl>
  );
}

function KeyValue({ label, value }: { label: string; value: string }) {
  return (
    <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3">
      <KeyValueRow label={label} value={value} />
    </dl>
  );
}

function KeyValueRow({ label, value }: { label: string; value: ReactNode }) {
  return (
    <>
      <dt className="text-muted-foreground capitalize">{label}</dt>
      <dd className="min-w-0 break-words">{value}</dd>
    </>
  );
}

function AddStageBody({
  input,
  showWarnings,
}: {
  input: z.infer<typeof addStageInputSchema>;
  showWarnings: boolean;
}) {
  const project = useQuery(projectDetailQueryOptions(input.project_id));
  const stageLabel = stageOf(input.stage).label;

  return (
    <div className="min-w-0 space-y-3">
      {project.isPending ? (
        <StatusLine text="Memuat data project…" pending />
      ) : project.isError ? (
        <Alert variant="destructive">
          <AlertDescription>
            {project.error instanceof ApiError && project.error.status === 404
              ? "Project tidak ditemukan."
              : "Data project gagal dimuat."}
          </AlertDescription>
        </Alert>
      ) : (
        <ProjectSummary
          project={project.data}
          stageKey={input.stage}
          stageLabel={stageLabel}
          showWarnings={showWarnings}
        />
      )}

      <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-1">
        <KeyValueRow label="Stage" value={stageLabel} />
        <KeyValueRow label="Tanggal" value={formatSafeDate(input.date)} />
      </dl>

      {input.reason ? (
        <div className="min-w-0 space-y-1">
          <p className="text-muted-foreground text-xs">
            Alasan dari AI (tidak masuk ke data project)
          </p>
          <p className="min-w-0 whitespace-pre-wrap break-words">
            {input.reason}
          </p>
        </div>
      ) : null}
    </div>
  );
}

type ProjectSummaryProps = {
  project: {
    customer: { name: string };
    owner: { full_name: string };
    products: { name: string }[];
    current_stage: StageKey | null;
    is_closed: boolean;
    can_edit: boolean;
    stages: { stage: StageKey; date: string }[];
  };
  stageKey: StageKey;
  stageLabel: string;
  /** Peringatan hanya relevan saat usulan masih menunggu keputusan. */
  showWarnings: boolean;
};

function ProjectSummary({
  project,
  stageKey,
  stageLabel,
  showWarnings,
}: ProjectSummaryProps) {
  const duplicate = project.stages.find((s) => s.stage === stageKey);
  const warnings: string[] = [];
  if (duplicate) {
    warnings.push(
      `Stage ${stageLabel} sudah tercatat pada ${formatSafeDate(duplicate.date)}. Usulan ini akan ditolak server.`,
    );
  }
  if (project.is_closed) warnings.push("Project sudah ditutup.");
  if (!project.can_edit) {
    warnings.push(
      "Anda bukan pemilik project ini. Usulan akan ditolak server.",
    );
  }

  return (
    <div className="min-w-0 space-y-2">
      <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-1">
        <KeyValueRow label="Customer" value={project.customer.name} />
        <KeyValueRow label="Pemilik" value={project.owner.full_name} />
        <KeyValueRow
          label="Produk"
          value={project.products.map((p) => p.name).join(", ") || "—"}
        />
        <KeyValueRow
          label="Stage saat ini"
          value={
            project.current_stage
              ? stageOf(project.current_stage).label
              : "Belum ada stage"
          }
        />
      </dl>
      {project.stages.length > 0 ? (
        <ul className="min-w-0 space-y-0.5 text-muted-foreground text-xs">
          {project.stages.map((s) => (
            <li key={s.stage} className="min-w-0 break-words">
              {stageOf(s.stage).label}: {formatSafeDate(s.date)}
            </li>
          ))}
        </ul>
      ) : null}
      {showWarnings
        ? warnings.map((warning) => (
            <Alert key={warning} variant="destructive">
              <AlertDescription>{warning}</AlertDescription>
            </Alert>
          ))
        : null}
    </div>
  );
}

type ActionFooterProps = ActionCardProps & { projectId: string | undefined };

function ActionFooter({
  part,
  projectId,
  isLastMessage,
  busy,
  onRespond,
}: ActionFooterProps) {
  switch (part.state) {
    case "approval-requested":
      if (!isLastMessage) return <StatusLine text="Tidak dijawab" />;
      return (
        <div className="flex flex-wrap gap-2">
          <Button size="sm" disabled={busy} onClick={() => onRespond(true)}>
            <Check />
            Setujui
          </Button>
          <Button
            size="sm"
            variant="outline"
            disabled={busy}
            onClick={() => onRespond(false)}
          >
            <X />
            Tolak
          </Button>
        </div>
      );
    case "approval-responded":
      return part.approval?.approved ? (
        <StatusLine text="Disetujui, menyimpan…" pending />
      ) : (
        <StatusLine text="Ditolak. Tidak ada perubahan." icon={Ban} />
      );
    case "output-available": {
      const outcome = parseOutcome(part.output);
      if (outcome === null) return <StatusLine text="Hasil tidak dikenali." />;
      if (outcome.ok === false) {
        return (
          <Alert variant="destructive">
            <AlertDescription>
              {failureText(outcome, "Usulan tidak bisa disimpan.")}
            </AlertDescription>
          </Alert>
        );
      }
      const detail = outcome.message ?? outcome.receipt?.detail;
      return (
        <div role="status" className="space-y-1.5">
          <p className="flex items-center gap-2 font-medium text-positive">
            <Check className="size-4 shrink-0" />
            Tersimpan
          </p>
          {detail ? (
            <p className="break-words text-muted-foreground text-xs">
              {detail}
            </p>
          ) : null}
          {projectId ? <DealLink projectId={projectId} /> : null}
        </div>
      );
    }
    case "output-denied":
      return <StatusLine text="Ditolak. Tidak ada perubahan." icon={Ban} />;
    case "output-error":
      return (
        <Alert variant="destructive">
          <AlertDescription>
            {part.errorText ?? "Usulan gagal diproses."}
          </AlertDescription>
        </Alert>
      );
    default:
      return <StatusLine text="Menyiapkan usulan…" pending />;
  }
}

function StatusLine({
  text,
  pending = false,
  icon: Icon,
}: {
  text: string;
  pending?: boolean;
  icon?: typeof Ban;
}) {
  return (
    <p
      role="status"
      className="flex min-w-0 items-center gap-2 break-words text-muted-foreground"
    >
      {pending ? (
        <Loader2 className="size-4 shrink-0 motion-safe:animate-spin" />
      ) : Icon ? (
        <Icon className="size-4 shrink-0" />
      ) : null}
      {text}
    </p>
  );
}

/** Tanggal dari input AI. Tanggal tidak valid ditampilkan apa adanya. */
function formatSafeDate(date: string): string {
  return /^\d{4}-\d{2}-\d{2}$/.test(date) ? formatTanggal(date) : date;
}
