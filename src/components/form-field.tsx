import type { ReactNode } from "react";
import type { FieldValues, Path, UseFormSetError } from "react-hook-form";
import { Label } from "@/components/ui/label";
import { ApiError, toastApiError } from "@/lib/api-error";
import { cn } from "@/lib/utils";

/** Label, kontrol, petunjuk, dan pesan error satu field form. */
export function FormField({
  id,
  label,
  error,
  hint,
  className,
  children,
}: {
  id?: string;
  label: ReactNode;
  error?: string;
  hint?: ReactNode;
  className?: string;
  children: ReactNode;
}) {
  return (
    <div className={cn("flex flex-col gap-1.5", className)}>
      <Label htmlFor={id}>{label}</Label>
      {children}
      {hint && !error ? (
        <p className="text-muted-foreground text-xs">{hint}</p>
      ) : null}
      {error ? (
        <p className="text-destructive text-xs" role="alert">
          {error}
        </p>
      ) : null}
    </div>
  );
}

/**
 * Menampilkan error dari server. Pesan field dipasang ke form jika nama
 * field-nya dikenal; sisanya ditampilkan sebagai toast.
 */
export function applyServerError<T extends FieldValues>(
  error: unknown,
  setError: UseFormSetError<T>,
  knownFields: readonly Path<T>[],
): void {
  if (error instanceof ApiError && error.fields) {
    let applied = false;
    for (const [key, message] of Object.entries(error.fields)) {
      const field = knownFields.find((name) => name === key);
      if (field) {
        setError(field, { type: "server", message });
        applied = true;
      }
    }
    if (applied) {
      return;
    }
  }
  toastApiError(error);
}
