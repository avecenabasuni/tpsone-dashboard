// Import project Funnel dari XLSX/CSV: definisi kolom template dan parser
// nilai sel. Murni dan agnostik runtime: dipakai browser (template, pratinjau
// lokal) dan server (validasi ulang sebelum menyimpan).

import { DEAL_REG_MAX, DISTRIBUTOR_MAX } from "./deal-fields";
import {
  FUNNEL_STATUS_LABELS,
  FUNNEL_STATUSES,
  type FunnelStatus,
} from "./funnel-status";
import type { DealCurrency, PocResult } from "./schemas/project";
import { STAGES, type StageKey } from "./stages";
import type { TenantDivision } from "./tenant";

/** Kunci kolom import (nama field di body request). */
export const IMPORT_COLUMNS = [
  "customer",
  "owner_email",
  "products",
  "sales",
  "sales_division",
  "deal_value",
  "deal_currency",
  "bant_budget",
  "bant_authority",
  "bant_need",
  "bant_timeline",
  "poc_start",
  "poc_end",
  "poc_result",
  "stages",
  "funnel_status",
  "deal_type",
  "target_close",
  "distributor",
  "deal_reg",
  "license_end",
  "notes",
] as const;
export type ImportColumn = (typeof IMPORT_COLUMNS)[number];

/** Baris mentah dari file: teks per kolom (kosong = tidak diisi). */
export type ImportRawRow = Partial<Record<ImportColumn, string>>;

export type ImportColumnDef = {
  key: ImportColumn;
  /** Judul kolom di template (dicocokkan tanpa beda huruf besar/kecil). */
  header: string;
  required: boolean;
  help: string;
  /** Judul lain yang juga dikenali, mis. judul kolom sheet PS. */
  aliases?: string[];
};

export const IMPORT_COLUMN_DEFS: ImportColumnDef[] = [
  {
    key: "customer",
    header: "Customer",
    required: true,
    help: "Nama customer. Customer baru dibuat otomatis bila belum ada.",
  },
  {
    key: "owner_email",
    header: "Email pemilik",
    required: true,
    help: "Email Berca staff pemilik project, anggota aktif tim tujuan.",
  },
  {
    key: "products",
    header: "Produk",
    required: true,
    help: "Nama produk aktif di katalog tim, pisahkan dengan koma. Produk yang belum dipegang pemilik otomatis ditambahkan.",
  },
  {
    key: "sales",
    header: "Sales",
    required: true,
    help: "Nama sales. Sales baru dibuat bila Divisi sales diisi.",
  },
  {
    key: "sales_division",
    header: "Divisi sales",
    required: false,
    help: "Kode divisi sales (mis. ERI). Wajib bila nama sales ada di lebih dari satu divisi atau belum terdaftar.",
  },
  {
    key: "deal_value",
    header: "Deal value",
    required: false,
    help: "Angka tanpa desimal, mis. 1250000000. Kosong = 0.",
  },
  {
    key: "deal_currency",
    header: "Mata uang",
    required: false,
    help: "IDR atau USD. Kosong = IDR.",
  },
  {
    key: "bant_budget",
    header: "BANT Budget",
    required: false,
    help: "Ya atau Tidak.",
  },
  {
    key: "bant_authority",
    header: "BANT Authority",
    required: false,
    help: "Ya atau Tidak.",
  },
  {
    key: "bant_need",
    header: "BANT Need",
    required: false,
    help: "Ya atau Tidak.",
  },
  {
    key: "bant_timeline",
    header: "BANT Timeline",
    required: false,
    help: "Ya atau Tidak.",
  },
  {
    key: "poc_start",
    header: "POC mulai",
    required: false,
    help: "Tanggal YYYY-MM-DD atau DD/MM/YYYY.",
  },
  {
    key: "poc_end",
    header: "POC selesai",
    required: false,
    help: "Tanggal YYYY-MM-DD atau DD/MM/YYYY, tidak lebih awal dari POC mulai.",
  },
  {
    key: "poc_result",
    header: "Hasil POC",
    required: false,
    help: "Success atau Failed. Kosong = belum ada hasil.",
  },
  {
    key: "stages",
    header: "Stage",
    required: false,
    help: `Stage yang sudah dicapai, pisahkan dengan koma: ${STAGES.map((s) => s.label).join(", ")}. Dicatat dengan tanggal hari import.`,
  },
  {
    key: "funnel_status",
    header: "Status funnel",
    required: false,
    help: `${FUNNEL_STATUSES.map((s) => FUNNEL_STATUS_LABELS[s]).join(", ")}. Kosong = mengikuti stage.`,
  },
  {
    key: "deal_type",
    header: "Jenis deal",
    required: false,
    help: "New atau Renewal.",
    aliases: ["New/Renewal"],
  },
  {
    key: "target_close",
    header: "Target close",
    required: false,
    help: "Bulan target close: 2026-12, DEC-Q4-FY26, atau Dec 2026.",
    aliases: ["Target Close Date"],
  },
  {
    key: "distributor",
    header: "Distributor",
    required: false,
    help: `Nama distributor, mis. Tech Data. Maksimal ${DISTRIBUTOR_MAX} karakter.`,
    aliases: ["Disty"],
  },
  {
    key: "deal_reg",
    header: "Deal reg",
    required: false,
    help: `Nomor atau catatan deal registration. Maksimal ${DEAL_REG_MAX} karakter.`,
  },
  {
    key: "license_end",
    header: "Lisensi berakhir",
    required: false,
    help: "Tanggal YYYY-MM-DD atau DD/MM/YYYY.",
    aliases: ["License End", "License Expiry"],
  },
  {
    key: "notes",
    header: "Catatan",
    required: false,
    help: "Catatan bebas, maksimal 5000 karakter.",
  },
];

/** Maksimal baris per file dan per request simpan. */
export const MAX_IMPORT_ROWS = 500;
export const IMPORT_CHUNK_SIZE = 50;

/** Contoh baris template per divisi. */
export const IMPORT_EXAMPLES: Record<TenantDivision, ImportRawRow> = {
  tps: {
    customer: "PT Contoh Nusantara",
    owner_email: "nama.staff@berca.co.id",
    products: "Fortinet",
    sales: "Nama Sales",
    sales_division: "ERI",
    deal_value: "1250000000",
    deal_currency: "IDR",
    bant_budget: "Ya",
    bant_authority: "Ya",
    bant_need: "Ya",
    bant_timeline: "Tidak",
    poc_start: "2026-11-03",
    poc_end: "2026-11-28",
    poc_result: "Success",
    stages: "Presentation, Demo Solution, POC",
    funnel_status: "",
    deal_type: "New",
    target_close: "2026-12",
    distributor: "",
    deal_reg: "",
    license_end: "",
    notes: "Menunggu approval budget dari divisi IT.",
  },
  ps: {
    customer: "PT Contoh Nusantara",
    owner_email: "nama.ps@berca.co.id",
    products: "Fortinet",
    sales: "Nama Sales",
    sales_division: "ERI",
    deal_value: "75000",
    deal_currency: "USD",
    bant_budget: "Ya",
    bant_authority: "Tidak",
    bant_need: "Ya",
    bant_timeline: "Ya",
    poc_start: "",
    poc_end: "",
    poc_result: "",
    stages: "",
    funnel_status: "Commit",
    deal_type: "Renewal",
    target_close: "DEC-Q4-FY26",
    distributor: "Tech Data",
    deal_reg: "",
    license_end: "2027-12-31",
    notes: "Renewal lisensi, menunggu PO.",
  },
};

/** Cocokkan judul kolom file ke kunci import (tanpa beda huruf/spasi). */
export function columnForHeader(header: string): ImportColumn | null {
  const wanted = header.trim().toLowerCase().replace(/\s+/g, " ");
  const def = IMPORT_COLUMN_DEFS.find(
    (column) =>
      column.header.toLowerCase() === wanted ||
      column.key === wanted ||
      (column.aliases ?? []).some((alias) => alias.toLowerCase() === wanted),
  );
  return def?.key ?? null;
}

function clean(value: string | undefined): string {
  return (value ?? "").trim();
}

/** Daftar dipisah koma, titik koma, atau baris baru; duplikat dibuang. */
export function parseList(value: string | undefined): string[] {
  return [
    ...new Set(
      clean(value)
        .split(/[,;\n]/)
        .map((item) => item.trim())
        .filter(Boolean),
    ),
  ];
}

/** Deal value: semua selain digit dibuang (Rp, titik/koma ribuan). Kosong = 0. */
export function parseDealValue(value: string | undefined): number | null {
  const text = clean(value);
  if (text === "") return 0;
  if (/[-]/.test(text)) return null;
  const digits = text.replace(/[,.]\d{1,2}$/, "").replace(/\D/g, "");
  if (digits === "") return null;
  const number = Number(digits);
  return Number.isSafeInteger(number) ? number : null;
}

export function parseCurrency(value: string | undefined): DealCurrency | null {
  const text = clean(value).toLowerCase();
  if (text === "" || ["idr", "rp", "rupiah"].includes(text)) return "IDR";
  if (["usd", "us$", "$", "dollar", "dolar"].includes(text)) return "USD";
  return null;
}

/** BANT: Ya/Y/1/25/true/x = 25; kosong/Tidak/0/false = 0. */
export function parseBant(value: string | undefined): 0 | 25 | null {
  const text = clean(value).toLowerCase();
  if (["", "tidak", "t", "no", "n", "0", "false", "-"].includes(text)) return 0;
  if (["ya", "y", "yes", "1", "25", "true", "x", "v", "✓"].includes(text)) {
    return 25;
  }
  return null;
}

function pad(n: number): string {
  return String(n).padStart(2, "0");
}

function validDate(y: number, m: number, d: number): string | null {
  const date = new Date(Date.UTC(y, m - 1, d));
  if (
    date.getUTCFullYear() !== y ||
    date.getUTCMonth() !== m - 1 ||
    date.getUTCDate() !== d
  ) {
    return null;
  }
  return `${y}-${pad(m)}-${pad(d)}`;
}

/**
 * Tanggal: YYYY-MM-DD, DD/MM/YYYY, DD-MM-YYYY, atau nomor seri Excel.
 * Kosong = null (tidak diisi); format salah = undefined.
 */
export function parseDate(
  value: string | undefined,
): string | null | undefined {
  const text = clean(value);
  if (text === "") return null;
  let match = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(text);
  if (match)
    return (
      validDate(Number(match[1]), Number(match[2]), Number(match[3])) ??
      undefined
    );
  match = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/.exec(text);
  if (match)
    return (
      validDate(Number(match[3]), Number(match[2]), Number(match[1])) ??
      undefined
    );
  if (/^\d{5}(\.\d+)?$/.test(text)) {
    // Nomor seri Excel (hari sejak 1899-12-30).
    const date = new Date(
      Date.UTC(1899, 11, 30) + Math.floor(Number(text)) * 86_400_000,
    );
    return (
      validDate(
        date.getUTCFullYear(),
        date.getUTCMonth() + 1,
        date.getUTCDate(),
      ) ?? undefined
    );
  }
  return undefined;
}

export function parsePocResult(
  value: string | undefined,
): PocResult | null | undefined {
  const text = clean(value).toLowerCase();
  if (text === "") return null;
  if (["success", "sukses", "berhasil"].includes(text)) return "success";
  if (["failed", "fail", "gagal"].includes(text)) return "failed";
  return undefined;
}

function keyed(text: string): string {
  return text
    .trim()
    .toLowerCase()
    .replace(/[\s_-]+/g, " ");
}

/** Stage dari label atau kunci (mis. "Demo Solution", "demo_solution", "POC"). */
export function parseStages(value: string | undefined): {
  stages: StageKey[];
  unknown: string[];
} {
  const stages: StageKey[] = [];
  const unknown: string[] = [];
  for (const item of parseList(value)) {
    const stage = STAGES.find(
      (s) => keyed(s.label) === keyed(item) || keyed(s.key) === keyed(item),
    );
    if (stage) stages.push(stage.key);
    else unknown.push(item);
  }
  return { stages: [...new Set(stages)], unknown };
}

export function parseFunnelStatus(
  value: string | undefined,
): FunnelStatus | null | undefined {
  const text = clean(value);
  if (text === "") return null;
  const status = FUNNEL_STATUSES.find(
    (s) =>
      keyed(FUNNEL_STATUS_LABELS[s]) === keyed(text) ||
      keyed(s) === keyed(text),
  );
  return status ?? undefined;
}
