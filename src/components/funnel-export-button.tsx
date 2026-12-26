import { Download, Ellipsis, FileUp, Loader2 } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { IconAction } from "@/components/icon-action";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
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
  onImport,
}: {
  filters: FunnelFilters;
  disabled?: boolean;
  onImport?: () => void;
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
        <IconAction
          label={
            busy
              ? `Mengekspor ${progress}`
              : onImport
                ? "Impor dan ekspor"
                : "Ekspor project"
          }
          variant="outline"
          className="border-border"
          disabled={(!onImport && disabled) || busy}
          aria-busy={busy || undefined}
        >
          {busy ? (
            <Loader2 className="animate-spin" />
          ) : onImport ? (
            <Ellipsis className="size-5" />
          ) : (
            <Download />
          )}
        </IconAction>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        {onImport ? (
          <>
            <DropdownMenuItem onSelect={onImport}>
              <FileUp />
              Impor project
            </DropdownMenuItem>
            <DropdownMenuSeparator />
          </>
        ) : null}
        <DropdownMenuItem disabled={disabled} onSelect={() => void run("xlsx")}>
          <Download />
          Ekspor ke Excel
        </DropdownMenuItem>
        <DropdownMenuItem disabled={disabled} onSelect={() => void run("csv")}>
          <Download />
          Ekspor ke CSV
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
