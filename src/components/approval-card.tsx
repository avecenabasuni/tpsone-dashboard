// Kartu usulan `add_stage` di panel chat (K12-6). Data project dibaca dari
// server, bukan dari teks AI. Teks dari AI (alasan) hanya ditampilkan sebagai
// teks biasa. Alasan tidak masuk ke data project, tapi tetap tersimpan di
// riwayat chat.

import { formatTanggal } from "@shared/format";
import { STAGE_KEYS, type StageKey, stageOf } from "@shared/stages";
import { useQuery } from "@tanstack/react-query";
import type { ToolUIPart } from "ai";
import { Check, Loader2, X } from "lucide-react";
import { z } from "zod";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { ApiError } from "@/lib/api-error";
import { projectDetailQueryOptions } from "@/lib/projects";

const addStageInputSchema = z.object({
  project_id: z.string().min(1),
  stage: z.enum(STAGE_KEYS),
  date: z.string(),
  reason: z.string().optional(),
});

const addStageOutputSchema = z.object({
  ok: z.boolean(),
  message: z.string().optional(),
});

type ApprovalCardProps = {
  part: ToolUIPart;
  isLastMessage: boolean;
  busy: boolean;
  onRespond: (approved: boolean) => void;
};

export function ApprovalCard({
  part,
  isLastMessage,
  busy,
  onRespond,
}: ApprovalCardProps) {
  const parsed = addStageInputSchema.safeParse(part.input);
  if (!parsed.success) {
    return <StatusLine text="Menyiapkan usulan…" />;
  }
  return (
    <ApprovalDetail
      part={part}
      input={parsed.data}
      isLastMessage={isLastMessage}
      busy={busy}
      onRespond={onRespond}
    />
  );
}

type ApprovalDetailProps = Omit<ApprovalCardProps, "part"> & {
  part: ToolUIPart;
  input: z.infer<typeof addStageInputSchema>;
};

function ApprovalDetail({
  part,
  input,
  isLastMessage,
  busy,
  onRespond,
}: ApprovalDetailProps) {
  const project = useQuery(projectDetailQueryOptions(input.project_id));
  const stageLabel = stageOf(input.stage).label;

  return (
    <div className="min-w-0 space-y-3 rounded-md border bg-background p-3 text-sm">
      <p className="font-medium">Usulan stage</p>

      {project.isPending ? (
        <StatusLine text="Memuat data project…" />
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
          showWarnings={part.state === "approval-requested"}
        />
      )}

      <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-1">
        <dt className="text-muted-foreground">Stage</dt>
        <dd className="min-w-0 break-words">{stageLabel}</dd>
        <dt className="text-muted-foreground">Tanggal</dt>
        <dd className="min-w-0 break-words">{formatSafeDate(input.date)}</dd>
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

      <ApprovalStatus
        part={part}
        isLastMessage={isLastMessage}
        busy={busy}
        onRespond={onRespond}
      />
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
        <dt className="text-muted-foreground">Customer</dt>
        <dd className="min-w-0 break-words">{project.customer.name}</dd>
        <dt className="text-muted-foreground">TPS</dt>
        <dd className="min-w-0 break-words">{project.owner.full_name}</dd>
        <dt className="text-muted-foreground">Produk</dt>
        <dd className="min-w-0 break-words">
          {project.products.map((p) => p.name).join(", ") || "—"}
        </dd>
        <dt className="text-muted-foreground">Stage saat ini</dt>
        <dd className="min-w-0 break-words">
          {project.current_stage
            ? stageOf(project.current_stage).label
            : "Belum ada stage"}
        </dd>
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

type ApprovalStatusProps = {
  part: ToolUIPart;
  isLastMessage: boolean;
  busy: boolean;
  onRespond: (approved: boolean) => void;
};

function ApprovalStatus({
  part,
  isLastMessage,
  busy,
  onRespond,
}: ApprovalStatusProps) {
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
      return (
        <StatusLine
          text={part.approval?.approved ? "Disetujui, menyimpan…" : "Ditolak"}
          pending={part.approval?.approved === true}
        />
      );
    case "output-available": {
      const output = addStageOutputSchema.safeParse(part.output);
      if (!output.success) return <StatusLine text="Hasil tidak dikenali." />;
      if (output.data.ok) return <StatusLine text="Tersimpan" />;
      return (
        <Alert variant="destructive">
          <AlertDescription>
            {output.data.message ?? "Usulan tidak bisa disimpan."}
          </AlertDescription>
        </Alert>
      );
    }
    case "output-denied":
      return <StatusLine text="Ditolak" />;
    case "output-error":
      return (
        <Alert variant="destructive">
          <AlertDescription>
            {part.errorText ?? "Usulan gagal diproses."}
          </AlertDescription>
        </Alert>
      );
    default:
      return <StatusLine text="Menyiapkan usulan…" />;
  }
}

function StatusLine({
  text,
  pending = false,
}: {
  text: string;
  pending?: boolean;
}) {
  return (
    <p className="flex min-w-0 items-center gap-2 break-words text-muted-foreground">
      {pending ? <Loader2 className="size-4 shrink-0 animate-spin" /> : null}
      {text}
    </p>
  );
}

/** Tanggal dari input AI. Tanggal tidak valid ditampilkan apa adanya. */
function formatSafeDate(date: string): string {
  return /^\d{4}-\d{2}-\d{2}$/.test(date) ? formatTanggal(date) : date;
}
