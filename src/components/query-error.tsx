// Pesan error untuk data yang gagal dimuat, dengan tombol coba lagi. Dipakai
// di halaman dan drawer yang memakai useQuery. Error 401 tidak sampai di sini,
// karena sudah ditangani redirect ke login.
import { RotateCcw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ApiError, errorMessage } from "@/lib/api-error";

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
      <p className="max-w-full text-destructive [overflow-wrap:anywhere]">
        {error instanceof ApiError
          ? errorMessage(error)
          : "Data gagal dimuat. Coba lagi."}
      </p>
      {error instanceof ApiError && error.requestId && (
        <details className="max-w-full text-muted-foreground text-xs">
          <summary className="cursor-pointer">Kode Bantuan</summary>
          <code className="break-all">{error.requestId}</code>
        </details>
      )}
      <Button type="button" variant="outline" size="sm" onClick={onRetry}>
        <RotateCcw aria-hidden />
        Coba lagi
      </Button>
    </div>
  );
}
