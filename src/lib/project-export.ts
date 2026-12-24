// Export Funnel sesuai filter yang sedang aktif. Data diambil lewat
// `GET /api/projects` (hak akses sama persis dengan tabel), halaman per
// halaman, lalu dirakit jadi CSV atau XLSX di browser.
import { todayJakarta } from "@shared/dates";
import { EXPORT_HEADERS, exportRows, toCsv } from "@shared/project-export";
import { PROJECT_PAGE_SIZE_MAX } from "@shared/schemas/project";
import type { ProjectView } from "@shared/types";
import { api } from "./api";
import { unwrap } from "./api-error";
import { downloadBlob } from "./chart-export";
import type { FunnelFilters } from "./projects";

/** Batas baris satu export supaya browser tetap ringan. */
export const EXPORT_MAX_ROWS = 5000;

export type ExportFormat = "csv" | "xlsx";

export type ExportResult = { rows: number; truncated: boolean };

export async function fetchAllProjects(
  filters: FunnelFilters,
  onProgress?: (loaded: number, total: number) => void,
): Promise<{ items: ProjectView[]; total: number }> {
  const base: Record<string, string> = {};
  for (const [key, value] of Object.entries(filters)) {
    if (key === "page" || key === "page_size") continue;
    if (value !== undefined && value !== "") base[key] = String(value);
  }
  const items: ProjectView[] = [];
  let total = 0;
  for (let page = 1; items.length < EXPORT_MAX_ROWS; page += 1) {
    const result = await unwrap(
      api.api.projects.$get({
        query: {
          ...base,
          page: String(page),
          page_size: String(PROJECT_PAGE_SIZE_MAX),
        },
      }),
    );
    total = result.total;
    items.push(...result.items);
    onProgress?.(Math.min(items.length, total), total);
    if (result.items.length === 0 || items.length >= total) break;
  }
  return { items: items.slice(0, EXPORT_MAX_ROWS), total };
}

function fileName(format: ExportFormat): string {
  return `funnel-radar-${todayJakarta()}.${format}`;
}

export async function exportFunnel(
  filters: FunnelFilters,
  format: ExportFormat,
  onProgress?: (loaded: number, total: number) => void,
): Promise<ExportResult> {
  const { items, total } = await fetchAllProjects(filters, onProgress);
  if (format === "csv") {
    downloadBlob(
      new Blob([toCsv(items)], { type: "text/csv;charset=utf-8" }),
      fileName("csv"),
    );
  } else {
    const rows = exportRows(items);
    const { default: writeXlsxFile } = await import("write-excel-file/browser");
    await writeXlsxFile(
      [
        {
          sheet: "Funnel",
          data: [
            EXPORT_HEADERS.map((value) => ({
              value,
              fontWeight: "bold" as const,
              backgroundColor: "#EDEDEB",
            })),
            ...rows.map((row) =>
              row.map((value) =>
                value === null
                  ? null
                  : typeof value === "number"
                    ? { type: Number, value }
                    : { type: String, value },
              ),
            ),
          ],
          columns: EXPORT_HEADERS.map((header) => ({
            width: Math.max(12, Math.min(40, header.length + 6)),
          })),
          stickyRowsCount: 1,
        },
      ],
      { worker: false },
    ).toFile(fileName("xlsx"));
  }
  return { rows: items.length, truncated: total > items.length };
}
