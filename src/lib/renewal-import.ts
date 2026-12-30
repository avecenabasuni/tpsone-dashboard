import type { z } from "zod";
import { endpoint } from "./api-request";

export const columns = [
  ["owner", "PIC Commercial (PS)"],
  ["customer", "Customer"],
  ["product", "Produk"],
  ["kind", "Jenis Renewal"],
  ["ends_on", "Tanggal Berakhir"],
  ["starts_on", "Tanggal Mulai"],
  ["technical", "PIC Technical (TPS)"],
  ["team", "Tim PS"],
  ["technical_team", "Tim TPS"],
  ["amount", "Nilai Layanan"],
  ["currency", "Mata Uang"],
  ["contract_number", "Nomor Kontrak"],
  ["sales", "Sales PIC"],
  ["notes", "Catatan"],
] as const;
export type ImportRow = Record<(typeof columns)[number][0], string> & {
  line: string;
};
type Result = {
  rows: { index: number; error: string | null }[];
  saved: boolean;
};
export const importRenewals = endpoint("POST", "/renewals/import")<
  Result,
  z.ZodType<
    { rows: ImportRow[]; commit: boolean },
    { rows: ImportRow[]; commit: boolean }
  >
>();

function text(value: unknown): string {
  if (value instanceof Date)
    return `${value.getUTCFullYear()}-${String(value.getUTCMonth() + 1).padStart(2, "0")}-${String(value.getUTCDate()).padStart(2, "0")}`;
  return value == null ? "" : String(value).trim();
}
export async function readRenewalFile(file: File): Promise<ImportRow[]> {
  if (!file.name.toLowerCase().endsWith(".xlsx"))
    throw new Error("Pilih file .xlsx.");
  if (file.size > 5 * 1024 * 1024)
    throw new Error("Ukuran file maksimal 5 MB.");
  const { readSheet } = await import("read-excel-file/browser");
  const table = (await readSheet(file, { worker: false })) as unknown[][];
  const headerIndex = table.findIndex((row) => row.some((cell) => text(cell)));
  if (headerIndex < 0) throw new Error("File kosong.");
  const headers = (table[headerIndex] ?? []).map(text);
  const required = columns.slice(0, 5).map(([, label]) => label);
  const missing = required.filter((label) => !headers.includes(label));
  if (missing.length)
    throw new Error(`Lengkapi kolom ${missing.join(", ")} di file Excel.`);
  if (new Set(headers.filter(Boolean)).size !== headers.filter(Boolean).length)
    throw new Error("Nama kolom tidak boleh berulang.");
  const unknown = headers.filter(
    (header) => header && !columns.some(([, label]) => label === header),
  );
  if (unknown.length)
    throw new Error(
      `Kolom ${unknown.join(", ")} tidak dikenali. Gunakan template impor kontrak.`,
    );
  const rows = table.slice(headerIndex + 1).flatMap((row, index) => {
    if (!row.some((cell) => text(cell))) return [];
    return [
      {
        ...Object.fromEntries(
          columns.map(([key, label]) => [
            key,
            text(row[headers.indexOf(label)]),
          ]),
        ),
        line: String(index + headerIndex + 2),
      } as ImportRow,
    ];
  });
  if (!rows.length || rows.length > 100)
    throw new Error("File harus berisi 1 sampai 100 baris.");
  return rows;
}
export async function downloadRenewalTemplate() {
  const { default: writeXlsxFile } = await import("write-excel-file/browser");
  await writeXlsxFile(
    [
      {
        sheet: "Data",
        data: [
          columns.map(([, label]) => ({
            value: label,
            fontWeight: "bold" as const,
          })),
        ],
        columns: columns.map(() => ({ width: 24 })),
        stickyRowsCount: 1,
      },
      {
        sheet: "Petunjuk",
        data: [
          [
            {
              value:
                "Satu baris untuk satu layanan. Maksimal 100 baris per file.",
            },
          ],
          [
            {
              value:
                "Isi lima kolom pertama. Gunakan nama lengkap PIC, customer, dan produk sesuai data master.",
            },
          ],
          [
            {
              value:
                "PIC Technical (TPS) bersifat opsional. Isi Tim PS atau Tim TPS hanya jika ada beberapa penugasan yang cocok.",
            },
          ],
          [
            {
              value:
                "Pilih License, Subscription, Principal Support, JSL Maintenance, Managed Services, atau Lainnya untuk jenis renewal.",
            },
          ],
          [
            {
              value:
                "Tanggal memakai YYYY-MM-DD. Nilai layanan berupa bilangan bulat. Kosongkan jika belum diketahui. Mata uang IDR atau USD.",
            },
          ],
          [
            {
              value:
                "Sales PIC bersifat opsional. Nama yang sama pada beberapa divisi tidak dapat dipilih melalui impor.",
            },
          ],
        ],
        columns: [{ width: 100 }],
      },
    ],
    { worker: false },
  ).toFile("template-import-renewals.xlsx");
}
