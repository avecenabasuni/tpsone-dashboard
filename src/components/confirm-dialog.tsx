import type { ReactNode } from "react";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";

/** Dialog konfirmasi untuk aksi yang sulit dibatalkan (hapus, nonaktifkan). */
export function ConfirmDialog({
  open,
  onOpenChange,
  title,
  description,
  confirmLabel,
  destructive = false,
  pending = false,
  onConfirm,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description: ReactNode;
  confirmLabel: string;
  destructive?: boolean;
  pending?: boolean;
  onConfirm: () => void;
}) {
  return (
    <AlertDialog
      open={open}
      onOpenChange={(next) => {
        if (!pending || next) onOpenChange(next);
      }}
    >
      <AlertDialogContent
        onCancelOutside={pending ? undefined : () => onOpenChange(false)}
      >
        <AlertDialogHeader>
          <AlertDialogTitle>{title}</AlertDialogTitle>
          <AlertDialogDescription>{description}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={pending}>Batal</AlertDialogCancel>
          <AlertDialogAction
            className="h-auto min-h-10 max-w-full"
            disabled={pending}
            aria-busy={pending}
            variant={destructive ? "destructive" : "default"}
            onClick={(event) => {
              // Dialog ditutup oleh pemanggil setelah mutasi selesai.
              event.preventDefault();
              onConfirm();
            }}
          >
            <span className="grid min-w-0 place-items-center whitespace-normal [overflow-wrap:anywhere]">
              <span
                className="col-start-1 row-start-1 aria-[hidden=true]:invisible"
                aria-hidden={pending}
              >
                {confirmLabel}
              </span>
              <span
                className="col-start-1 row-start-1 aria-[hidden=true]:invisible"
                aria-hidden={!pending}
              >
                Memproses…
              </span>
            </span>
          </AlertDialogAction>
        </AlertDialogFooter>
        <span className="sr-only" role="status">
          {pending ? "Memproses…" : ""}
        </span>
      </AlertDialogContent>
    </AlertDialog>
  );
}
