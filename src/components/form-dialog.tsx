import { useBlocker } from "@tanstack/react-router";
import { type ReactNode, useEffect, useId, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogFooter } from "@/components/ui/dialog";
import { useDialogViewport } from "@/hooks/use-dialog-viewport";

/** Klik di luar, Escape dan Batal mengikuti aturan tutup yang sama.
 * Pertahankan isian selama konfirmasi tanpa membuka modal kedua. */
export function FormDialog({
  open,
  onOpenChange,
  dirty,
  pending = false,
  className,
  children,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  dirty: boolean | (() => boolean);
  pending?: boolean;
  className?: string;
  children: ReactNode;
}) {
  const viewport = useDialogViewport(open);
  const [dismissed, setDismissed] = useState(false);
  const changed = () => (typeof dirty === "function" ? dirty() : dirty);
  const blocker = useBlocker({
    disabled: !open || typeof dirty !== "function",
    shouldBlockFn: changed,
    enableBeforeUnload: changed,
    withResolver: true,
  });
  const confirmOpen = dismissed || blocker.status === "blocked";
  const resumeEditing = () => {
    blocker.reset?.();
    setDismissed(false);
  };
  const titleId = useId();
  const descriptionId = useId();
  const resume = useRef<HTMLButtonElement>(null);
  const previousFocus = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (!open) {
      setDismissed(false);
      previousFocus.current = null;
    } else if (confirmOpen) {
      resume.current?.focus();
    } else {
      previousFocus.current?.focus();
    }
  }, [open, confirmOpen]);

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next && pending) return;
        if (!next && confirmOpen) {
          resumeEditing();
          return;
        }
        if (!next && changed()) {
          setDismissed(true);
          return;
        }
        onOpenChange(next);
      }}
    >
      <DialogContent
        data-confirm={confirmOpen || undefined}
        ref={viewport}
        className={confirmOpen ? "sm:max-w-md" : className}
        {...(confirmOpen
          ? { "aria-labelledby": titleId, "aria-describedby": descriptionId }
          : {})}
      >
        <div
          data-slot="form-fields"
          onFocusCapture={(event) => {
            if (
              event.target.matches("input, textarea, select, [role=combobox]")
            ) {
              previousFocus.current = event.target;
            }
          }}
          className={confirmOpen ? "hidden" : "contents"}
        >
          {children}
        </div>
        {confirmOpen ? (
          <>
            <h2 id={titleId} className="pr-6 font-semibold text-lg">
              Buang perubahan?
            </h2>
            <p id={descriptionId} className="text-muted-foreground text-sm">
              Perubahan yang belum disimpan akan hilang.
            </p>
            <DialogFooter>
              <Button
                ref={resume}
                type="button"
                variant="outline"
                onClick={resumeEditing}
              >
                Lanjutkan mengisi
              </Button>
              <Button
                type="button"
                variant="destructive"
                disabled={pending}
                onClick={() => {
                  onOpenChange(false);
                  blocker.proceed?.();
                }}
              >
                Buang perubahan
              </Button>
            </DialogFooter>
          </>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}
