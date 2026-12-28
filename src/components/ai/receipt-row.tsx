// Hasil tool tulis otomatis (log_activity, add_comment) sebagai baris receipt
// ringkas. Gagal ditampilkan sebagai baris merah dengan pesan server.
import type { ToolUIPart } from "ai";
import { Check, TriangleAlert } from "lucide-react";
import { DealLink } from "@/components/ai/deal-link";
import {
  failureText,
  parseOutcome,
  projectIdOfInput,
  toolMeta,
  toolNameOf,
} from "@/components/ai/tool-meta";

export function ReceiptRow({ part }: { part: ToolUIPart }) {
  const meta = toolMeta(toolNameOf(part));
  const Icon = meta.icon;
  const outcome = parseOutcome(part.output);
  const failed =
    part.state === "output-error" || (outcome !== null && outcome.ok === false);

  if (failed) {
    return (
      <div
        role="status"
        className="flex min-w-0 items-start gap-2 rounded-lg border border-destructive/30 bg-destructive/5 px-3 py-2 text-xs"
      >
        <TriangleAlert className="mt-0.5 size-3.5 shrink-0 text-destructive" />
        <p className="min-w-0 break-words text-destructive">
          {part.state === "output-error"
            ? (part.errorText ?? "Aksi gagal dijalankan.")
            : failureText(outcome, "Aksi gagal dijalankan.")}
        </p>
      </div>
    );
  }

  const receipt = outcome?.receipt;
  const projectId =
    receipt?.project_id ?? outcome?.project_id ?? projectIdOfInput(part.input);

  return (
    <div
      role="status"
      className="flex min-w-0 items-start gap-2.5 rounded-lg bg-raised px-3 py-2 text-xs"
    >
      <span className="mt-0.5 grid size-5 shrink-0 place-items-center rounded-xs bg-intelligence/10 text-intelligence">
        <Icon className="size-3" />
      </span>
      <div className="min-w-0 flex-1 space-y-0.5">
        <p className="flex min-w-0 items-center gap-1 font-medium text-foreground">
          <span className="min-w-0 truncate">
            {receipt?.title ?? meta.done}
          </span>
          <Check
            aria-label="Tersimpan"
            className="size-3 shrink-0 text-positive"
          />
        </p>
        {receipt?.detail ? (
          <p className="line-clamp-2 break-words text-muted-foreground">
            {receipt.detail}
          </p>
        ) : null}
        {projectId ? <DealLink projectId={projectId} /> : null}
      </div>
    </div>
  );
}
