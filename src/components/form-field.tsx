import { type ReactNode, useId } from "react";
import type { FieldValues, Path, UseFormSetError } from "react-hook-form";
import { FieldContext } from "@/components/ui/field-context";
import { Label } from "@/components/ui/label";
import { ApiError, apiErrorToastMessage, toastApiError } from "@/lib/api-error";
import { cn } from "@/lib/utils";

/** Label, kontrol, petunjuk, dan pesan error satu field form. */
export function FormField({
  id,
  label,
  error,
  hint,
  required,
  className,
  children,
}: {
  id?: string;
  label: ReactNode;
  error?: string;
  hint?: ReactNode;
  required?: boolean;
  className?: string;
  children: ReactNode;
}) {
  const descriptionId = useId();
  return (
    <div
      className={cn(
        "flex min-w-0 flex-col gap-1.5 [overflow-wrap:anywhere]",
        className,
      )}
    >
      <Label htmlFor={id}>
        {label}
        {required && (
          <span className="text-destructive" aria-hidden="true">
            *
          </span>
        )}
      </Label>
      <FieldContext.Provider
        value={{
          id,
          descriptionId: error || hint ? descriptionId : undefined,
          invalid: Boolean(error),
          required,
        }}
      >
        {children}
      </FieldContext.Provider>
      {hint && !error ? (
        <p id={descriptionId} className="text-muted-foreground text-xs">
          {hint}
        </p>
      ) : null}
      {error ? (
        <p id={descriptionId} className="text-destructive text-xs" role="alert">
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
  local = false,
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
  if (local)
    setError("root.server", {
      type: "server",
      message: apiErrorToastMessage(error),
    });
  else toastApiError(error);
}
