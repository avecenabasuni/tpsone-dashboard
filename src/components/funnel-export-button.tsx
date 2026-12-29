import { formatNumber } from "@shared/format";
import { Download, Ellipsis, FileUp, Loader2 } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { IconAction } from "@/components/icon-action";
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
  scope,
  total,
  onImport,
}: {
  filters: FunnelFilters;
  scope: string;
  total: number | undefined;
  onImport?: () => void;
}) {
  const [progress, setProgress] = useState<string | null>(null);
  const busy = progress !== null;
  const disabled = !total;

  async function run(format: ExportFormat) {
    setProgress("Menyiapkan ekspor…");
    try {
      const result = await exportFunnel(filters, format, (loaded, total) =>
        setProgress(
          `Mengekspor ${formatNumber(loaded)} dari ${formatNumber(total)} project…`,
        ),
      );
      if (result.rows === 0) {
        toast.info("Tidak ada project dengan filter ini.");
      } else if (result.truncated) {
        toast.warning(
          `Diekspor ${formatNumber(result.rows)} project pertama. Persempit filter untuk sisanya.`,
        );
      } else {
        toast.success(`${formatNumber(result.rows)} project diekspor.`);
      }
    } catch (error) {
      toastApiError(error);
    } finally {
      setProgress(null);
    }
  }

  return (
    <DropdownMenu>
      <span className="sr-only" role="status">
        {progress}
      </span>
      <DropdownMenuTrigger asChild>
        <IconAction
          label={
            busy ? progress : onImport ? "Impor dan ekspor" : "Ekspor project"
          }
          variant="outline"
          className="border-border"
          disabled={(!onImport && disabled) || busy}
          aria-busy={busy || undefined}
        >
          {busy ? (
            <Loader2 className="motion-safe:animate-spin" />
          ) : onImport ? (
            <Ellipsis className="size-5" />
          ) : (
            <Download />
          )}
        </IconAction>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="end"
        className="w-[min(20rem,calc(100vw-2rem))]"
      >
        {onImport ? (
          <>
            <DropdownMenuItem onSelect={onImport}>
              <FileUp />
              Impor project
            </DropdownMenuItem>
            <DropdownMenuSeparator />
          </>
        ) : null}
        <DropdownMenuLabel className="wrap-anywhere">
          {total === undefined
            ? "Jumlah project belum tersedia"
            : total > EXPORT_MAX_ROWS
              ? `Ekspor ${formatNumber(EXPORT_MAX_ROWS)} dari ${formatNumber(total)} project`
              : `Ekspor ${formatNumber(total)} project`}
          <span className="mt-1 block font-normal text-muted-foreground text-xs">
            {scope}.
          </span>
          {total !== undefined && total > EXPORT_MAX_ROWS ? (
            <span className="mt-1 block font-normal text-xs">
              Hanya {formatNumber(EXPORT_MAX_ROWS)} project pertama sesuai
              urutan. Persempit filter untuk mengekspor sisanya.
            </span>
          ) : null}
        </DropdownMenuLabel>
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
