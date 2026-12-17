import { Download, Loader2 } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { toastApiError } from "@/lib/api-error";
import {
  EXPORT_MAX_ROWS,
  type ExportFormat,
  exportFunnel,
} from "@/lib/project-export";
import type { FunnelFilters } from "@/lib/projects";

/** Export Funnel sesuai filter aktif. Kolom depan mengikuti sheet PS. */
export function FunnelExportButton({
  filters,
  disabled = false,
}: {
  filters: FunnelFilters;
  disabled?: boolean;
}) {
  const [progress, setProgress] = useState<string | null>(null);
  const busy = progress !== null;

  async function run(format: ExportFormat) {
    setProgress("Menyiapkan...");
    try {
      const result = await exportFunnel(filters, format, (loaded, total) =>
        setProgress(`${loaded}/${total}`),
      );
      if (result.rows === 0) {
        toast.info("Tidak ada project dengan filter ini.");
      } else if (result.truncated) {
        toast.warning(
          `Diekspor ${result.rows} project pertama (maksimal ${EXPORT_MAX_ROWS}). Persempit filter untuk sisanya.`,
        );
      } else {
        toast.success(`${result.rows} project diekspor.`);
      }
    } catch (error) {
      toastApiError(error);
    } finally {
      setProgress(null);
    }
  }

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant="outline"
          className="border-border"
          disabled={disabled || busy}
          aria-busy={busy || undefined}
        >
          {busy ? <Loader2 className="animate-spin" /> : <Download />}
          {busy ? `Export ${progress}` : "Export"}
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuLabel className="font-normal text-muted-foreground text-xs">
          Sesuai filter yang aktif
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        <DropdownMenuItem onSelect={() => void run("xlsx")}>
          Excel (.xlsx)
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={() => void run("csv")}>
          CSV (.csv)
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
