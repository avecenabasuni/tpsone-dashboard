import { todayJakarta } from "@shared/dates";
import { formatTanggal } from "@shared/format";
import { TENANT_DIVISION_LABELS } from "@shared/tenant";
import type { ProjectLinkCandidate } from "@shared/types";
import { Users } from "lucide-react";
import { useId } from "react";
import { FunnelStatusBadge } from "@/components/funnel-status-badge";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import { cn } from "@/lib/utils";

/**
 * Pilihan pasangan: ID deal yang digabung, atau `"new"` untuk deal
 * terpisah (keduanya string; `"new"` bukan format ID project).
 */
export type LinkChoice = string;

function CandidateSummary({ candidate }: { candidate: ProjectLinkCandidate }) {
  return (
    <span className="flex min-w-0 flex-col gap-1">
      <span className="flex flex-wrap items-center gap-1.5 font-medium">
        {TENANT_DIVISION_LABELS[candidate.division]} · {candidate.tenant.name}
        <FunnelStatusBadge status={candidate.funnel_status} />
      </span>
      <span className="text-muted-foreground text-xs">
        Owner {candidate.owner_short_name} · {candidate.products.join(", ")} ·
        dibuat {formatTanggal(todayJakarta(candidate.created_at))}
      </span>
    </span>
  );
}

/**
 * Deal yang sama di divisi lain, ditampilkan sebelum project disimpan. Satu
 * kandidat: digabung otomatis kecuali pengguna memilih deal terpisah. Lebih
 * dari satu: pengguna memilih salah satu, atau deal terpisah.
 */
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
  const [only] = candidates;
  if (!only) return null;

  if (candidates.length === 1) {
    const separate = value === "new";
    return (
      <div className="flex flex-col gap-3 rounded-xl bg-raised p-4 text-sm sm:col-span-2">
        <div className="flex items-start gap-3">
          <Users
            className="mt-0.5 size-4 shrink-0 text-muted-foreground"
            aria-hidden="true"
          />
          <div className="flex min-w-0 flex-col gap-2">
            <p className="font-medium">
              {separate
                ? "Deal terpisah akan dibuat."
                : "Deal yang sama sudah ada di divisi lain. Menyimpan akan menggabungkan tim Anda ke deal ini."}
            </p>
            <CandidateSummary candidate={only} />
            {separate ? null : (
              <p className="text-muted-foreground text-xs">
                Deal yang ada dipakai bersama: pemilik yang dipilih jadi owner
                di tim Anda, isian lain di form ini tidak dipakai.
              </p>
            )}
          </div>
        </div>
        <div className="flex items-center gap-2 pl-7">
          <Checkbox
            id={`${id}-separate`}
            checked={separate}
            onCheckedChange={(checked) =>
              onChange(checked === true ? "new" : only.id)
            }
          />
          <Label htmlFor={`${id}-separate`} className="font-normal">
            Buat deal terpisah saja
          </Label>
        </div>
        {error ? (
          <p role="alert" className="pl-7 text-destructive text-xs">
            {error}
          </p>
        ) : null}
      </div>
    );
  }

  return (
    <fieldset
      className="flex flex-col gap-2 rounded-xl bg-raised p-4 text-sm sm:col-span-2"
      aria-describedby={error ? `${id}-error` : undefined}
    >
      <legend className="flex items-center gap-2 font-medium">
        <Users className="size-4 text-muted-foreground" aria-hidden="true" />
        Ada {candidates.length} deal yang sama di divisi lain. Pilih yang mau
        digabung.
      </legend>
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
              className="mt-1 size-4 accent-[var(--brand)]"
            />
            {candidate ? (
              <CandidateSummary candidate={candidate} />
            ) : (
              <span className="font-medium">Buat deal terpisah</span>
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
