import { Download, Loader2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { unwrap } from "@/lib/api-error";
import { type ColumnId, exportTable } from "@/lib/renewal-columns";
import { type Contract, type RegisterFilter, renewals } from "@/lib/renewals";

type ExportQuery = RegisterFilter & { q?: string };
type ExportSource = { query: ExportQuery } | { selection: Contract[] };

export function ExportContracts(
  props: ExportSource & {
    visible: ColumnId[];
    disabled: boolean;
  },
) {
  const { visible, disabled } = props;
  const selectedOnly = "selection" in props;
  const [busy, setBusy] = useState(false);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  async function allResults(query: ExportQuery) {
    const items: Contract[] = [];
    let total: number | undefined;
    for (let page = 1; mounted.current; page++) {
      const batch = await unwrap(
        renewals.list({
          query: { ...query, page: String(page), limit: "200" },
        }),
      );
      total ??= batch.total;
      if (total !== batch.total || batch.page !== page || !batch.items.length)
        throw new Error();
      items.push(...batch.items);
      if (items.length >= total) break;
    }
    if (!mounted.current) return [];
    if (
      new Set(items.map((i) => i.id)).size !== total ||
      items.length !== total
    )
      throw new Error();
    return items;
  }
  async function run(format: "csv" | "xlsx") {
    setBusy(true);
    try {
      const [{ csvCell }, { downloadBlob }] = await Promise.all([
        import("@shared/project-export"),
        import("@/lib/chart-export"),
      ]);
      const items = selectedOnly
        ? props.selection
        : await allResults(props.query);
      if (!mounted.current || !items.length) return;
      const rows = exportTable(items, visible);
      if (format === "xlsx") {
        const { downloadWorkbook } = await import("@/lib/renewal-workbook");
        if (mounted.current)
          await downloadWorkbook(
            selectedOnly ? "Renewals-pilihan" : "Renewals",
            [{ sheet: "Renewals", rows }],
          );
        return;
      }
      const csv = rows.map((row) => row.map(csvCell).join(",")).join("\r\n");
      downloadBlob(
        new Blob(["\uFEFF", csv, "\r\n"], { type: "text/csv;charset=utf-8" }),
        selectedOnly ? "Renewals-pilihan.csv" : "Renewals.csv",
      );
    } catch {
      if (mounted.current)
        toast.error("Ekspor kontrak gagal. Muat ulang daftar dan coba lagi.");
    } finally {
      if (mounted.current) setBusy(false);
    }
  }
  const label = selectedOnly ? "Ekspor pilihan" : "Ekspor hasil filter";
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          size={selectedOnly ? "sm" : "default"}
          variant={selectedOnly ? "default" : "outline"}
          aria-label={label}
          title={label}
          disabled={busy || disabled}
          aria-busy={busy}
        >
          {busy ? (
            <Loader2 className="motion-safe:animate-spin" />
          ) : (
            <Download />
          )}
          {selectedOnly ? (
            "Ekspor pilihan"
          ) : (
            <span className="max-sm:sr-only">Ekspor</span>
          )}
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuItem onSelect={() => void run("xlsx")}>
          {selectedOnly ? "Ekspor pilihan ke Excel" : "Ekspor ke Excel"}
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={() => void run("csv")}>
          {selectedOnly ? "Ekspor pilihan ke CSV" : "Ekspor ke CSV"}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
