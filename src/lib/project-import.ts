// Membaca file import Funnel (XLSX/CSV) dan membuat template per divisi.
// Semua di browser; server memvalidasi ulang setiap sel.
import {
  columnForHeader,
  IMPORT_COLUMN_DEFS,
  IMPORT_EXAMPLES,
  type ImportColumn,
  type ImportRawRow,
  MAX_IMPORT_ROWS,
} from "@shared/project-import";
import { TENANT_DIVISION_LABELS, type TenantDivision } from "@shared/tenant";

export type ParsedImportFile = {
  rows: ImportRawRow[];
  /** Judul kolom di file yang tidak dikenal (diabaikan). */
  unknownHeaders: string[];
  /** Kolom wajib yang tidak ada di file. */
  missingHeaders: string[];
  /** Baris data melebihi batas dan tidak dibaca. */
  truncated: boolean;
};

export const MAX_IMPORT_FILE_BYTES = 5 * 1024 * 1024;

function pad(n: number): string {
  return String(n).padStart(2, "0");
}

/** Sel menjadi teks: tanggal → YYYY-MM-DD, boolean → Ya/Tidak. */
function cellText(value: unknown): string {
  if (value === null || value === undefined) return "";
  if (value instanceof Date) {
    // Tanggal Excel dibaca sebagai UTC tengah malam.
    return `${value.getUTCFullYear()}-${pad(value.getUTCMonth() + 1)}-${pad(value.getUTCDate())}`;
  }
  if (typeof value === "boolean") return value ? "Ya" : "Tidak";
  return String(value).trim();
}

function toRows(table: unknown[][]): ParsedImportFile {
  const isEmpty = (row: unknown[]) =>
    row.every((cell) => cellText(cell) === "");
  const headerIndex = table.findIndex((row) => !isEmpty(row));
  if (headerIndex < 0) {
    return {
      rows: [],
      unknownHeaders: [],
      missingHeaders: [],
      truncated: false,
    };
  }
  const headers = (table[headerIndex] ?? []).map(cellText);
  const columns = headers.map(columnForHeader);
  const unknownHeaders = headers.filter(
    (header, index) => header !== "" && columns[index] === null,
  );
  const present = new Set(columns.filter(Boolean));
  const missingHeaders = IMPORT_COLUMN_DEFS.filter(
    (def) => def.required && !present.has(def.key),
  ).map((def) => def.header);

  const dataRows = table.slice(headerIndex + 1).filter((row) => !isEmpty(row));
  const rows = dataRows.slice(0, MAX_IMPORT_ROWS).map((row) => {
    const out: ImportRawRow = {};
    columns.forEach((column, index) => {
      if (column) out[column as ImportColumn] = cellText(row[index]);
    });
    return out;
  });
  return {
    rows,
    unknownHeaders,
    missingHeaders,
    truncated: dataRows.length > MAX_IMPORT_ROWS,
  };
}

/** Baca file XLSX atau CSV (sheet pertama untuk XLSX). */
export async function readImportFile(file: File): Promise<ParsedImportFile> {
  if (file.size > MAX_IMPORT_FILE_BYTES) {
    throw new Error("File lebih dari 5 MB. Pecah menjadi beberapa file.");
  }
  const name = file.name.toLowerCase();
  if (name.endsWith(".csv")) {
    const [text, { default: Papa }] = await Promise.all([
      file.text(),
      import("papaparse"),
    ]);
    const parsed = Papa.parse<string[]>(text.replace(/^﻿/, ""), {
      skipEmptyLines: "greedy",
    });
    return toRows(parsed.data);
  }
  if (name.endsWith(".xlsx")) {
    const { readSheet } = await import("read-excel-file/browser");
    const data = await readSheet(file, { worker: false });
    return toRows(data as unknown[][]);
  }
  throw new Error("Format file harus .xlsx atau .csv.");
}

function templateRows(division: TenantDivision): string[][] {
  const example = IMPORT_EXAMPLES[division];
  return [
    IMPORT_COLUMN_DEFS.map((def) => def.header),
    IMPORT_COLUMN_DEFS.map((def) => example[def.key] ?? ""),
  ];
}

function fileBase(division: TenantDivision): string {
  return `template-import-funnel-${TENANT_DIVISION_LABELS[division].toLowerCase()}`;
}

/** Template XLSX: sheet Data (judul + contoh) dan sheet Petunjuk. */
export async function downloadXlsxTemplate(
  division: TenantDivision,
): Promise<void> {
  const [header = [], example = []] = templateRows(division);
  const guide = [
    [
      { value: "Kolom", fontWeight: "bold" as const },
      { value: "Wajib", fontWeight: "bold" as const },
      { value: "Keterangan", fontWeight: "bold" as const },
    ],
    ...IMPORT_COLUMN_DEFS.map((def) => [
      { value: def.header },
      { value: def.required ? "Ya" : "Tidak" },
      { value: def.help },
    ]),
    [],
    [
      {
        value: `Hapus baris contoh sebelum mengimpor. Satu baris = satu project untuk tim ${TENANT_DIVISION_LABELS[division]} yang dipilih saat import.`,
      },
    ],
  ];
  const { default: writeXlsxFile } = await import("write-excel-file/browser");
  await writeXlsxFile(
    [
      {
        sheet: "Data",
        data: [
          header.map((value) => ({
            value,
            fontWeight: "bold" as const,
            backgroundColor: "#EDEDEB",
          })),
          example.map((value) => ({ value })),
        ],
        columns: header.map((value) => ({
          width: Math.max(14, value.length + 4),
        })),
        stickyRowsCount: 1,
      },
      {
        sheet: "Petunjuk",
        data: guide,
        columns: [{ width: 18 }, { width: 8 }, { width: 90 }],
      },
    ],
    { worker: false },
  ).toFile(`${fileBase(division)}.xlsx`);
}

/** Template CSV: judul kolom + satu baris contoh (UTF-8 dengan BOM). */
export async function downloadCsvTemplate(
  division: TenantDivision,
): Promise<void> {
  const { default: Papa } = await import("papaparse");
  const csv = `﻿${Papa.unparse(templateRows(division))}\r\n`;
  const url = URL.createObjectURL(
    new Blob([csv], { type: "text/csv;charset=utf-8" }),
  );
  const link = document.createElement("a");
  link.href = url;
  link.download = `${fileBase(division)}.csv`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
