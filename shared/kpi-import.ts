// Baca Hoshin Plan Marketing dari workbook: satu baris per strategi dengan PIC,
// cara ukur, satuan, lalu target dan capaian 12 bulan. Fungsi murni.
import { MONTH_LABELS, sum } from "./hoshin";
import { KPI_NUMBER_MAX, type KpiImportRow } from "./schemas/kpi";
import { yearIn } from "./target-import";
import type { KpiPersonRef, KpiView } from "./types";

export type KpiFile = {
  /** Tahun di nama sheet atau nama file, `null` bila tidak tertulis. */
  year: number | null;
  rows: KpiImportRow[];
  /** Baris yang dilewati. */
  errors: string[];
};

const COLUMNS = {
  category: "kategori",
  parent: "nomor objective",
  objective: "nama objective",
  goal: "goal",
  code: "nomor strategy",
  title: "nama strategy",
  pic: "pic",
  measurement: "measurement",
  unit: "satuan",
  year: "target tahunan",
} as const;
type Column = keyof typeof COLUMNS;
const REQUIRED: readonly Column[] = ["code", "title", "pic"];

function cell(value: unknown): string {
  if (value === null || value === undefined) return "";
  const text = String(value)
    .split(/\r?\n/)
    .map((line) => line.trim().replace(/\s+/g, " "))
    .filter(Boolean)
    .join("\n");
  return text === "-" ? "" : text;
}

const head = (value: unknown) => cell(value).toLowerCase().replace(/\s+/g, " ");

/** Angka sel; sel kosong berarti 0, teks dan angka negatif tidak sah. */
function amount(value: unknown): number | null {
  if (cell(value) === "") return 0;
  if (typeof value !== "number" || value < 0 || value > KPI_NUMBER_MAX) {
    return null;
  }
  return Math.round(value * 100) / 100;
}

type Sheet = { name: string; rows: unknown[][] };

function layout(rows: readonly unknown[][]) {
  for (const [index, row] of rows.slice(0, 20).entries()) {
    const titles = row.map(head);
    const at = (title: string) => titles.indexOf(title);
    if (REQUIRED.some((column) => at(COLUMNS[column]) === -1)) continue;
    const months = (kind: string) =>
      MONTH_LABELS.map((month) => at(`${month.toLowerCase()} ${kind}`));
    return {
      first: index + 1,
      column: (name: Column) => at(COLUMNS[name]),
      targets: months("target"),
      actuals: months("capaian"),
    };
  }
  return null;
}

export function parseKpiFile(
  fileName: string,
  sheets: readonly Sheet[],
): KpiFile {
  for (const sheet of sheets) {
    const found = layout(sheet.rows);
    if (!found) continue;
    if (found.targets.includes(-1)) {
      return {
        year: null,
        rows: [],
        errors: [
          "Kolom target 12 bulan tidak lengkap (Jan Target sampai Des Target).",
        ],
      };
    }
    const year = yearIn(sheet.name) ?? yearIn(fileName);
    return { year, ...readRows(sheet.rows, found) };
  }
  return {
    year: null,
    rows: [],
    errors: [
      "Format file tidak dikenali. Baris judul harus berisi Nomor Strategy, Nama Strategy, PIC, dan target per bulan.",
    ],
  };
}

function readRows(
  sheet: readonly unknown[][],
  found: NonNullable<ReturnType<typeof layout>>,
): Pick<KpiFile, "rows" | "errors"> {
  const rows: KpiImportRow[] = [];
  const errors: string[] = [];
  const codes = new Set<string>();
  sheet.slice(found.first).forEach((raw, index) => {
    const line = found.first + index + 1;
    const get = (column: Column) => cell(raw[found.column(column)]);
    if (raw.every((value) => cell(value) === "")) return;
    const code = get("code");
    const skip = (reason: string) =>
      errors.push(`Baris ${line}${code ? ` (${code})` : ""}: ${reason}`);
    const missing = REQUIRED.filter((column) => get(column) === "");
    if (missing.length > 0) {
      skip(`kolom ${missing.map((c) => COLUMNS[c]).join(", ")} kosong.`);
      return;
    }
    if (codes.has(code)) {
      skip("kode sudah dipakai baris lain.");
      return;
    }
    const months = found.targets.map((column) => amount(raw[column]));
    if (months.includes(null)) {
      skip("target per bulan harus angka 0 atau lebih.");
      return;
    }
    const targets = months.map((value) => value ?? 0);
    const yearly = amount(raw[found.column("year")]);
    if (yearly && Math.abs(sum(targets) - yearly) > 0.01) {
      skip(
        `target tahunan ${yearly} tidak sama dengan jumlah 12 bulan (${sum(targets)}).`,
      );
      return;
    }
    const actuals = found.actuals.map((column) => amount(raw[column]) ?? 0);
    codes.add(code);
    rows.push({
      code,
      parent_code: get("parent") || null,
      category: get("category") || "Lainnya",
      objective: get("objective"),
      goal: get("goal"),
      title: get("title"),
      measurement: get("measurement"),
      unit: get("unit").replace(/\n/g, " "),
      pic_name: get("pic").replace(/\n/g, " "),
      months: targets,
      actuals: actuals.some((value) => value > 0) ? actuals : null,
    });
  });
  return { rows, errors };
}

const words = (name: string) =>
  name
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[^\p{L}\p{N} ]/gu, "")
    .split(/\s+/)
    .filter(Boolean);

/**
 * Akun untuk nama di file: nama yang sama persis, atau satu-satunya anggota tim
 * yang memuat semua kata nama itu. Bila lebih dari satu cocok, admin memilih.
 */
export function matchPerson(
  name: string,
  people: readonly KpiPersonRef[],
): string | null {
  const wanted = words(name);
  if (wanted.length === 0) return null;
  const exact = people.filter(
    (person) => words(person.full_name).join(" ") === wanted.join(" "),
  );
  if (exact.length === 1) return exact[0]?.id ?? null;
  const close = people.filter((person) => {
    const own = words(person.full_name);
    const [short, long] =
      own.length < wanted.length ? [own, wanted] : [wanted, own];
    return short.length > 1 && short.every((word) => long.includes(word));
  });
  return close.length === 1 ? (close[0]?.id ?? null) : null;
}

export type KpiImportChange = {
  row: KpiImportRow;
  status: "new" | "changed" | "same";
};

export type KpiImportPlan = {
  changes: KpiImportChange[];
  /** KPI tersimpan yang tidak ada di file. Tidak dihapus otomatis. */
  missing: KpiView[];
};

/** Bandingkan file dengan rencana tersimpan. Capaian tidak pernah ditimpa. */
export function planKpiImport(
  file: KpiFile,
  stored: readonly KpiView[],
): KpiImportPlan {
  const byCode = new Map(stored.map((item) => [item.code, item]));
  const same = (row: KpiImportRow, item: KpiView) =>
    row.parent_code === item.parent_code &&
    row.pic_name === item.pic.name &&
    (
      ["category", "objective", "goal", "title", "measurement", "unit"] as const
    ).every((key) => row[key] === item[key]) &&
    row.months.every((value, index) => value === item.months[index]) &&
    !row.actuals?.some(
      (value, index) =>
        value > 0 && !item.results.some((result) => result.month === index + 1),
    );
  return {
    changes: file.rows.map((row) => {
      const item = byCode.get(row.code);
      return {
        row,
        status: item ? (same(row, item) ? "same" : "changed") : "new",
      };
    }),
    missing: stored.filter(
      (item) => !file.rows.some((row) => row.code === item.code),
    ),
  };
}
