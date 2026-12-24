// Membaca file target di browser. Isinya dikenali parser di shared; server
// memvalidasi ulang setiap baris.
import { type KpiFile, parseKpiFile } from "@shared/kpi-import";
import {
  parseTargetFile,
  type TargetFile,
  type WorkbookSheet,
} from "@shared/target-import";

const MAX_BYTES = 5 * 1024 * 1024;

async function readSheets(file: File): Promise<WorkbookSheet[]> {
  if (file.size > MAX_BYTES) throw new Error("File lebih dari 5 MB.");
  const name = file.name.toLowerCase();
  if (name.endsWith(".csv")) {
    const text = (await file.text()).replace(/^\uFEFF/, "");
    const { default: Papa } = await import("papaparse");
    const { data } = Papa.parse<string[]>(text, { skipEmptyLines: "greedy" });
    return [{ name: file.name, rows: data }];
  }
  if (!name.endsWith(".xlsx")) {
    throw new Error("Format file harus .xlsx atau .csv.");
  }
  const { default: readXlsxFile } = await import("read-excel-file/browser");
  const sheets = await readXlsxFile(file, { worker: false });
  return sheets.map(({ sheet, data }) => ({ name: sheet, rows: data }));
}

export async function readTargetFile(file: File): Promise<TargetFile> {
  return parseTargetFile(await readSheets(file));
}

/** Hoshin Plan Marketing. Angka di CSV berupa teks, jadi hanya XLSX yang diterima. */
export async function readKpiFile(file: File): Promise<KpiFile> {
  if (!file.name.toLowerCase().endsWith(".xlsx")) {
    throw new Error("Format file harus .xlsx.");
  }
  return parseKpiFile(file.name, await readSheets(file));
}
