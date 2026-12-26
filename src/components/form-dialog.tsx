import { type ReactNode, useEffect, useId, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogFooter } from "@/components/ui/dialog";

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
  dirty: boolean;
  pending?: boolean;
  className?: string;
  children: ReactNode;
}) {
  const [confirmOpen, setConfirmOpen] = useState(false);
  const titleId = useId();
  const descriptionId = useId();
  const resume = useRef<HTMLButtonElement>(null);
  const previousFocus = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (!open) {
      setConfirmOpen(false);
      previousFocus.current = null;
    } else if (confirmOpen) {
      resume.current?.focus();
    } else {
      previousFocus.current?.focus();
      previousFocus.current = null;
    }
  }, [open, confirmOpen]);

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next && pending) return;
        if (!next && confirmOpen) {
          setConfirmOpen(false);
          return;
        }
        if (!next && dirty) {
          previousFocus.current =
            document.activeElement instanceof HTMLElement
              ? document.activeElement
              : null;
          setConfirmOpen(true);
          return;
        }
        onOpenChange(next);
      }}
    >
      <DialogContent
        className={confirmOpen ? "bg-card-solid sm:max-w-md" : className}
        {...(confirmOpen
          ? { "aria-labelledby": titleId, "aria-describedby": descriptionId }
          : {})}
      >
        <div
          data-slot="form-fields"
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
                onClick={() => setConfirmOpen(false)}
              >
                Lanjutkan mengisi
              </Button>
              <Button
                type="button"
                variant="destructive"
                disabled={pending}
                onClick={() => onOpenChange(false)}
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
