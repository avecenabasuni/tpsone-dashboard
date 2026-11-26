import { type ReactNode, useEffect, useState } from "react";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { Dialog, DialogContent } from "@/components/ui/dialog";

/**
 * Dialog berisi form. Tidak tertutup saat klik di luar kotak. Esc, tombol ✕,
 * dan tombol Batal (DialogClose) meminta konfirmasi jika isi form sudah diubah.
 * Menutup setelah simpan berhasil dilakukan pemanggil lewat onOpenChange(false)
 * langsung, sehingga tidak melewati konfirmasi. Selama `pending` (simpan sedang
 * berjalan), permintaan tutup diabaikan.
 */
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

  // Form ditutup pemanggil (misalnya setelah simpan berhasil): konfirmasi
  // yang mungkin masih terbuka ikut ditutup.
  useEffect(() => {
    if (!open) setConfirmOpen(false);
  }, [open]);

  return (
    <>
      <Dialog
        open={open}
        onOpenChange={(next) => {
          if (!next && pending) return;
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
