// Pesan error untuk data yang gagal dimuat, dengan tombol coba lagi. Dipakai
// di halaman dan drawer yang memakai useQuery. Error 401 tidak sampai di sini,
// karena sudah ditangani redirect ke login.
import { RotateCcw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { errorMessage } from "@/lib/api-error";

export function QueryError({
  error,
  onRetry,
}: {
  error: unknown;
  onRetry: () => void;
}) {
  return (
    <div
      role="alert"
      className="flex min-w-0 flex-col items-start gap-2 rounded-xl border border-destructive/30 bg-destructive/5 p-5 text-sm"
    >
      <p className="break-words text-destructive">{errorMessage(error)}</p>
      <Button variant="outline" size="sm" onClick={onRetry}>
        <RotateCcw />
        Coba lagi
      </Button>
    </div>
  );
}
