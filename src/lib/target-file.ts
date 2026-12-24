// Membaca file target di browser. Isinya dikenali parseTargetFile; server
// memvalidasi ulang setiap baris.
import { parseTargetFile, type TargetFile } from "@shared/target-import";

const MAX_BYTES = 5 * 1024 * 1024;

export async function readTargetFile(file: File): Promise<TargetFile> {
  if (file.size > MAX_BYTES) throw new Error("File lebih dari 5 MB.");
  const name = file.name.toLowerCase();
  if (name.endsWith(".csv")) {
    const text = (await file.text()).replace(/^\uFEFF/, "");
    const { default: Papa } = await import("papaparse");
    const { data } = Papa.parse<string[]>(text, { skipEmptyLines: "greedy" });
    return parseTargetFile([{ name: file.name, rows: data }]);
  }
  if (!name.endsWith(".xlsx")) {
    throw new Error("Format file harus .xlsx atau .csv.");
  }
  const { default: readXlsxFile } = await import("read-excel-file/browser");
  const sheets = await readXlsxFile(file, { worker: false });
  return parseTargetFile(
    sheets.map(({ sheet, data }) => ({ name: sheet, rows: data })),
  );
}
