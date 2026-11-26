import { type ReactNode, useState } from "react";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { Dialog, DialogContent } from "@/components/ui/dialog";

/**
 * Dialog berisi form. Tidak tertutup saat klik di luar kotak. Esc, tombol ✕,
 * dan tombol Batal (DialogClose) meminta konfirmasi jika isi form sudah diubah.
 * Menutup setelah simpan berhasil dilakukan pemanggil lewat onOpenChange(false)
 * langsung, sehingga tidak melewati konfirmasi.
 */
export function FormDialog({
  open,
  onOpenChange,
  dirty,
  className,
  children,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  dirty: boolean;
  className?: string;
  children: ReactNode;
}) {
  const [confirmOpen, setConfirmOpen] = useState(false);

  return (
    <>
      <Dialog
        open={open}
        onOpenChange={(next) => {
          if (!next && dirty) {
            setConfirmOpen(true);
            return;
          }
          onOpenChange(next);
        }}
      >
        <DialogContent
          className={className}
          onInteractOutside={(event) => event.preventDefault()}
        >
          {children}
        </DialogContent>
      </Dialog>
      <ConfirmDialog
        open={confirmOpen}
        onOpenChange={setConfirmOpen}
        title="Buang perubahan?"
        description="Isi form yang belum disimpan akan hilang."
        confirmLabel="Buang"
        destructive
        onConfirm={() => {
          setConfirmOpen(false);
          onOpenChange(false);
        }}
      />
    </>
  );
}
