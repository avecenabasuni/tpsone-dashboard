import { Check, Loader2 } from "lucide-react";

/** Keep the original button footprint while the mutation settles. */
export function SaveLabel({
  pending,
  saved,
  label,
}: {
  pending: boolean;
  saved: boolean;
  label: string;
}) {
  return (
    <span className="grid place-items-center" aria-live="polite">
      <span className="invisible col-start-1 row-start-1" aria-hidden>
        {label}
      </span>
      <span
        aria-hidden
        className="invisible col-start-1 row-start-1 flex items-center gap-1"
      >
        <Loader2 />
        Menyimpan…
      </span>
      <span className="col-start-1 row-start-1 flex items-center gap-1">
        {pending ? (
          <>
            <Loader2 aria-hidden className="motion-safe:animate-spin" />
            Menyimpan…
          </>
        ) : saved ? (
          <>
            <Check aria-hidden className="motion-fade" />
            Tersimpan
          </>
        ) : (
          label
        )}
      </span>
    </span>
  );
}
