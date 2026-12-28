import { todayJakarta } from "@shared/dates";
import { formatTanggal } from "@shared/format";
import type { ProjectLinkCandidate } from "@shared/types";
import { Users } from "lucide-react";
import { useId } from "react";
import { FunnelStatusBadge } from "@/components/funnel-status-badge";
import { PIC_LABELS } from "@/lib/project-labels";
import { cn } from "@/lib/utils";

/**
 * Pilihan pasangan: ID deal yang digabung, atau `"new"` untuk deal
 * terpisah (keduanya string; `"new"` bukan format ID project).
 */
export type LinkChoice = string;

function CandidateSummary({ candidate }: { candidate: ProjectLinkCandidate }) {
  return (
    <span className="flex min-w-0 flex-col gap-1 [overflow-wrap:anywhere]">
      {candidate.project_name && (
        <span className="font-medium">{candidate.project_name}</span>
      )}
      <span className="flex flex-wrap items-center gap-1.5 font-medium">
        <span>{candidate.tenant.name}</span>
        <FunnelStatusBadge status={candidate.funnel_status} />
      </span>
      <span className="flex flex-wrap gap-x-3 text-muted-foreground text-xs">
        <span>
          {PIC_LABELS[candidate.division]} {candidate.owner_short_name}
        </span>
        <span>{candidate.products.join(", ")}</span>
        <span>Dibuat {formatTanggal(todayJakarta(candidate.created_at))}</span>
      </span>
    </span>
  );
}

/** Setiap kecocokan perlu dikonfirmasi sebelum menautkan kedua tim. */
export function ProjectLinkChoice({
  candidates,
  value,
  onChange,
  error,
}: {
  candidates: ProjectLinkCandidate[];
  value: LinkChoice | null;
  onChange: (value: LinkChoice) => void;
  error?: string;
}) {
  const id = useId();
  if (!candidates.length) return null;
  return (
    <fieldset
      className="flex flex-col gap-2 rounded-xl bg-raised p-4 text-sm sm:col-span-2"
      aria-describedby={error ? `${id}-error` : undefined}
    >
      <legend className="flex items-center gap-2 font-medium">
        <Users className="size-4 text-muted-foreground" aria-hidden="true" />
        Ada deal serupa untuk customer dan produk ini.
      </legend>
      <p className="text-muted-foreground text-xs">
        Pilih deal untuk bergabung. Nilai, status, dan riwayatnya akan dipakai
        bersama.
      </p>
      {[...candidates.map((c) => c.id), "new"].map((option) => {
        const candidate = candidates.find((c) => c.id === option);
        const optionId = `${id}-${option}`;
        return (
          <label
            key={option}
            htmlFor={optionId}
            className={cn(
              "flex cursor-pointer items-start gap-3 rounded-lg border border-transparent px-3 py-2.5 transition-colors duration-150 ease-enterprise hover:bg-muted",
              value === option && "border-border bg-card",
            )}
          >
            <input
              id={optionId}
              type="radio"
              name={`${id}-link`}
              value={option}
              checked={value === option}
              onChange={() => onChange(option)}
              className="mt-0.5 size-4 shrink-0 accent-[var(--brand)]"
            />
            {candidate ? (
              <CandidateSummary candidate={candidate} />
            ) : (
              <span className="font-medium">
                Buat project baru untuk opportunity berbeda
              </span>
            )}
          </label>
        );
      })}
      {error ? (
        <p id={`${id}-error`} role="alert" className="text-destructive text-xs">
          {error}
        </p>
      ) : null}
    </fieldset>
  );
}
