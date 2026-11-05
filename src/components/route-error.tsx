// Error boundary dan halaman tidak ditemukan default untuk router. Dipasang
// di `createRouter` (src/main.tsx), jadi berlaku untuk semua route.
import {
  type ErrorComponentProps,
  Link,
  useRouter,
} from "@tanstack/react-router";
import { RotateCcw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ApiError } from "@/lib/api-error";

export function RouteError({ error, reset }: ErrorComponentProps) {
  const router = useRouter();
  const message =
    error instanceof ApiError
      ? error.message
      : "Terjadi kesalahan saat memuat halaman ini.";
  const requestId = error instanceof ApiError ? error.requestId : undefined;

  function retry() {
    void router.invalidate().then(() => reset());
  }

  return (
    <div className="mx-auto flex max-w-md min-w-0 flex-col gap-3 p-8 text-center">
      <h2 className="font-semibold text-lg">Halaman gagal dimuat</h2>
      <p className="break-words text-muted-foreground text-sm">{message}</p>
      {requestId ? (
        <p className="break-all text-muted-foreground text-xs">
          Kode: {requestId}
        </p>
      ) : null}
      <div>
        <Button variant="outline" size="sm" onClick={retry}>
          <RotateCcw />
          Coba lagi
        </Button>
      </div>
    </div>
  );
}

export function NotFound() {
  return (
    <div className="mx-auto flex max-w-md min-w-0 flex-col gap-3 p-8 text-center">
      <h2 className="font-semibold text-lg">Halaman tidak ditemukan</h2>
      <p className="text-muted-foreground text-sm">
        <Link to="/" className="underline underline-offset-4">
          Kembali ke beranda
        </Link>
      </p>
    </div>
  );
}
