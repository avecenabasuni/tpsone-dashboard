// Import Funnel (project) dari CSV spreadsheet lama ke D1.
//
// Script ini TIDAK menulis ke database. Ia membaca CSV dan data master hasil
// `wrangler d1 execute --json` (lihat MASTER_QUERY), memvalidasi tiap baris,
// lalu menulis file SQL:
//
//   <out>/funnel.sql          customer, sales, produk nonaktif, project, produk
//                             project, stage, dan audit (INSERT OR IGNORE)
//   <out>/funnel-rollback.sql DELETE semua baris yang dibuat funnel.sql
//   <out>/funnel-local-master.sql  master produksi untuk uji di D1 lokal
//
// Keputusan user 2026-11-06 (lihat percakapan import):
// - Satu baris sheet = satu project. Baris tanpa TPS dilewati.
// - Tanggal stage: stage tertinggi = Last Update, POC = POC Start (dijepit ke
//   rentang First..Last), stage lain = First Activity. Tanpa tanggal sama
//   sekali → 2026-01-01 dengan catatan di notes.
// - Kolom Stage jadi acuan. Management Status dibuang.
// - Deal value IDR dikonversi ke USD dengan kurs `usd_idr_rate` produksi.
// - Produk yang belum ada di dashboard dibuat nonaktif.
// - Nama customer dan sales dibakukan lewat CUSTOMER_ALIASES dan SALES_ALIASES.
//
// Pemakaian:
//   npx wrangler d1 execute tpsone-db --remote --json --command "<MASTER_QUERY>" > .wrangler/import/funnel-master.json
//   npx tsx scripts/import-funnel.ts <file.csv> .wrangler/import/funnel-master.json [--out .wrangler/import]
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { jakartaDayStartMs, todayJakarta } from "../shared/dates";
import { normalizeName } from "../shared/normalize";
import { deriveStageState, STAGES, type StageKey } from "../shared/stages";
import {
  ACTOR_EMAIL,
  clean,
  insertSql,
  PERSONNEL_BY_CSV_NAME,
  parseArgs,
  readCsv,
  readWranglerJson,
  sqlValue,
  stableId,
} from "./import-shared";

/** Query master untuk `funnel-master.json`. Urutan statement penting. */
export const MASTER_QUERY = [
  "SELECT id, email, full_name, short_name, title, role, is_admin, active FROM personnel",
  "SELECT id, name, color, active FROM products",
  "SELECT id, name, normalized_name, created_by, created_at, updated_at FROM customers",
  "SELECT id, name, normalized_name, division_id, created_by, created_at, updated_at FROM sales_people",
  "SELECT id, code FROM sales_divisions",
  "SELECT value_json FROM app_settings WHERE key = 'usd_idr_rate'",
  "SELECT count(*) AS total, sum(deleted_at IS NULL) AS live FROM projects",
].join("; ");

/** Tanggal pengganti untuk project yang tidak punya tanggal sama sekali. */
const UNKNOWN_DATE = "2026-01-01";
const UNKNOWN_DATE_NOTE = "[import] Tanggal stage tidak diketahui di sheet.";

/** Nama produk di CSV → nama produk di dashboard. */
const PRODUCT_ALIASES: Record<string, string> = {
  VMware: "VMware by Broadcom",
  ManageEngine: "Manage Engine",
  CheckPoint: "Check Point",
  Nvidia: "NVIDIA",
};

/** Nama customer di sheet → nama baku (keputusan user 2026-11-06). */
const CUSTOMER_ALIASES: Record<string, string> = {
  "Bukit Asam": "PT Bukit Asam Tbk",
  "PT Bukit Asam": "PT Bukit Asam Tbk",
  "Chemco Harapan Nusantara": "PT Chemco Harapan Nusantara",
  "Bayan Resources": "PT Bayan Resources Tbk",
  "PT Bank Rakyat Indonesia": "PT Bank Rakyat Indonesia (Persero) Tbk (BRI)",
  "PT Bank Rakyat Indonesia (BRI)":
    "PT Bank Rakyat Indonesia (Persero) Tbk (BRI)",
  BRI: "PT Bank Rakyat Indonesia (Persero) Tbk (BRI)",
  "Bank Raya": "PT Bank Raya Indonesia Tbk (BRI)",
  "Bank Raya Indonesia": "PT Bank Raya Indonesia Tbk (BRI)",
  "PT Bank Mestika": "PT Bank Mestika Dharma Tbk",
  "PT Bank Mestika Darma": "PT Bank Mestika Dharma Tbk",
  Mitratel: "PT Dayamitra Telekomunikasi Tbk (Mitratel)",
  "Icon Plus": "PLN Icon Plus",
  "Indonesian Power": "PLN Indonesia Power",
  "KB Bank Indonesia": "PT Bank KB Indonesia Tbk",
  "KB Indonesia": "PT Bank KB Indonesia Tbk",
  "AMMAN Mineral": "PT Amman Mineral Nusa Tenggara (AMNT)",
  "BKMS JIIPE": "PT Berkah Kawasan Manyar Sejahtera (JIIPE)",
  "PT. Berkah Kawasan Manyar Sejahtera JIIPE":
    "PT Berkah Kawasan Manyar Sejahtera (JIIPE)",
  XLSmart: "PT XLSMART Telecom Sejahtera Tbk",
  "PT XL SMART Tbk": "PT XLSMART Telecom Sejahtera Tbk",
  "XL Axiata": "PT XLSMART Telecom Sejahtera Tbk",
  "Bhumi Jati Tower": "PT Bhumi Jati Power",
  "Assahimas Chemical": "PT Asahimas Chemical",
  Mandiri: "PT Bank Mandiri (Persero) Tbk",
  Indexim: "PT Indexim Coalindo (Indexim Group)",
};

type SalesTarget = { name: string; division: string };

/**
 * Sales di sheet → nama dan divisi baku. Key `DIVISI|nama` (divisi kosong
 * ditulis `?`). Sales yang tidak ada di sini dipakai apa adanya dengan divisi
 * dari baris.
 */
const SALES_ALIASES: Record<string, SalesTarget> = {
  "CME|Ahamd Fuad": { name: "Ahmad Fuad Intikham", division: "CME" },
  "CME|Fadhil": { name: "Fadhil Setiawan", division: "CME" },
  "CME|Mariana": { name: "Mariana Suhardi", division: "CME" },
  "CI|Mariana Suhardi": { name: "Mariana Suhardi", division: "CME" },
  "CI|Benny": { name: "Benny Susanto", division: "CI" },
  "CI|Devi": { name: "Devi Wardini", division: "CI" },
  "CI|Kevin": { name: "Kevin Louis Gunawan", division: "CI" },
  "CI|Laura": { name: "Laura Canberry", division: "CI" },
  "CI|Laura Chanbery": { name: "Laura Canberry", division: "CI" },
  "CI|Nathalia": { name: "Nathalia Margaretha", division: "CI" },
  "CI|Nathalia margaretha": { name: "Nathalia Margaretha", division: "CI" },
  "CI|Novena": { name: "Novena Ranti", division: "CI" },
  "?|Novena Ranti": { name: "Novena Ranti", division: "CI" },
  "CI|Robby": { name: "Robby Tandiono", division: "CI" },
  "FSI|Atika Firdaus": { name: "Atika Firdaus", division: "CI" },
  "FSI|Dita Fatma Zulviana": { name: "Dita Fatma Zulviana", division: "CI" },
  "?|Ruth Simorangkir": { name: "Ruth Simorangkir", division: "CI" },
  "ERI|Fahmi": { name: "Fahmi Ardiansyah", division: "ERI" },
  "ERI|Fahmi Ardiansyah / Maria Villya Setyawan": {
    name: "Fahmi Ardiansyah",
    division: "ERI",
  },
  "ERI|Maria Villya": { name: "Maria Villya Setyawan", division: "ERI" },
  "ERI|Fitri": { name: "Fitri Mardhiyah", division: "ERI" },
  "ERI|Gebby": { name: "Gebby Veronika", division: "ERI" },
  "ERI|Shinta": { name: "Shinta Oktrivian", division: "ERI" },
  "ERI|Sophie Dwivita": {
    name: "Sophie Dwivita Evans Anthen",
    division: "ERI",
  },
  "ERI|Puty": { name: "Puti", division: "ERI" },
  "ERI|Nadia": { name: "Nadia Puspitasari", division: "ERI" },
  "CI|Nadia Puspitasari": { name: "Nadia Puspitasari", division: "ERI" },
  "?|Shada Ramadhani": { name: "Shada Ramadhani", division: "ERI" },
  "FSI|Husni": { name: "Husny Nugroho", division: "FSI" },
  "FSI|Husny": { name: "Husny Nugroho", division: "FSI" },
  "FSI|Resti": { name: "Resti Widiyanti", division: "FSI" },
};

/** Catatan tambahan untuk sales yang ditulis dua orang di sheet. */
const SALES_NOTES: Record<string, string> = {
  "Fahmi Ardiansyah / Maria Villya Setyawan":
    "[import] Sales di sheet: Fahmi Ardiansyah / Maria Villya Setyawan.",
};

const STAGE_BY_LABEL: Record<string, StageKey> = {
  presentation: "presentation",
  "demo solution": "demo_solution",
  sizing: "sizing",
  assessment: "assessment",
  poc: "poc",
  "tech. proposal": "tech_proposal",
  "tech proposal": "tech_proposal",
  "close won": "close_won",
  "close lost": "close_lost",
};

const STAGE_ORDER = new Map<StageKey, number>(
  STAGES.map((stage) => [stage.key, stage.order]),
);

const MONTHS: Record<string, string> = {
  jan: "01",
  feb: "02",
  mar: "03",
  apr: "04",
  may: "05",
  jun: "06",
  jul: "07",
  aug: "08",
  sep: "09",
  oct: "10",
  nov: "11",
  dec: "12",
};

/** Kolom CSV yang dipakai (indeks dari header). */
const COL = {
  no: 0,
  customer: 1,
  product: 2,
  tps: 3,
  division: 4,
  sales: 5,
  stage: 6,
  deal: 7,
  bantB: 8,
  bantA: 9,
  bantN: 10,
  bantT: 11,
  pocStart: 15,
  pocEnd: 16,
  first: 18,
  last: 19,
  notes: 22,
} as const;

/**
 * Tanggal di sheet → `YYYY-MM-DD`. Format yang dikenal: `2026-02-2`,
 * `10 Aug 2026`, dan `10/26/2026` (bulan/tanggal). Kosong atau `0` → null.
 */
export function parseSheetDate(value: string): string | null {
  const text = clean(value);
  if (!text || text === "0") return null;
  let match = text.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  if (match) {
    return `${match[1]}-${match[2]?.padStart(2, "0")}-${match[3]?.padStart(2, "0")}`;
  }
  match = text.match(/^(\d{1,2}) ([A-Za-z]{3})[a-z]* (\d{4})$/);
  const month = match ? MONTHS[match[2]?.toLowerCase() ?? ""] : undefined;
  if (match && month) {
    return `${match[3]}-${month}-${match[1]?.padStart(2, "0")}`;
  }
  match = text.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (match) {
    return `${match[3]}-${match[1]?.padStart(2, "0")}-${match[2]?.padStart(2, "0")}`;
  }
  throw new Error(`Tanggal tidak terbaca: "${value}"`);
}

/**
 * Angka uang dengan pemisah ribuan `.` atau `,`. Pemisah terakhir yang diikuti
 * 1–2 digit dianggap desimal dan dibuang.
 */
function parseAmount(token: string): number {
  const text = token.replace(/[.,]+$/, "");
  const last = Math.max(text.lastIndexOf("."), text.lastIndexOf(","));
  const decimals = last >= 0 ? text.length - last - 1 : 0;
  const integer = decimals >= 1 && decimals <= 2 ? text.slice(0, last) : text;
  const digits = integer.replace(/[.,]/g, "");
  if (!/^\d+$/.test(digits)) {
    throw new Error(`Angka tidak terbaca: "${token}"`);
  }
  return Number(digits);
}

/**
 * Deal value di sheet → USD. `note` berisi teks asli jika bukan angka biasa,
 * supaya informasinya tetap tersimpan di notes.
 */
export function parseDealValue(
  value: string,
  rate: number,
): { usd: number; note: string | null } {
  const text = clean(value);
  const plain = /^(Rp\.?|RP)?\s*[\d.,]+$/i.test(text);
  const note =
    text && !plain && text !== "-"
      ? `[import] Deal value di sheet: ${text}`
      : null;
  if (!text || /^(-|0|TBC|Rp\.? ?TBU)$/i.test(text)) {
    return { usd: 0, note };
  }
  if (text.startsWith("$")) {
    return { usd: parseAmount(text.slice(1)), note };
  }
  const totalIndex = text.toLowerCase().lastIndexOf("total");
  const scope = totalIndex >= 0 ? text.slice(totalIndex) : text;
  const rupiah = scope.match(/Rp\.?\s*([\d][\d.,]*)/i);
  const token =
    rupiah?.[1] ?? (plain ? text.replace(/^(Rp\.?|RP)\s*/i, "") : null);
  if (!token) {
    throw new Error(`Deal value tidak terbaca: "${value}"`);
  }
  return { usd: Math.round(parseAmount(token) / rate), note };
}

type Master = {
  personnel: {
    id: string;
    email: string;
    full_name: string;
    short_name: string;
    title: string | null;
    role: string;
    is_admin: number;
    active: number;
  }[];
  products: { id: string; name: string; color: string; active: number }[];
  customers: {
    id: string;
    name: string;
    normalized_name: string;
    created_by: string;
    created_at: number;
    updated_at: number;
  }[];
  salesPeople: {
    id: string;
    name: string;
    normalized_name: string;
    division_id: string;
    created_by: string;
    created_at: number;
    updated_at: number;
  }[];
  divisions: { id: string; code: string }[];
  rate: number;
  projects: { total: number; live: number };
};

function readMaster(path: string): Master {
  const results = readWranglerJson(path);
  if (results.length !== 7) {
    throw new Error(
      `funnel-master.json harus berisi 7 hasil query, dapat ${results.length}.`,
    );
  }
  const [personnel, products, customers, salesPeople, divisions, rate, count] =
    results as [
      Master["personnel"],
      Master["products"],
      Master["customers"],
      Master["salesPeople"],
      Master["divisions"],
      { value_json: string }[],
      { total: number; live: number | null }[],
    ];
  const rateValue = Number(JSON.parse(rate[0]?.value_json ?? "null"));
  if (!Number.isFinite(rateValue) || rateValue <= 0) {
    throw new Error("usd_idr_rate tidak ditemukan di master.");
  }
  return {
    personnel,
    products,
    customers,
    salesPeople,
    divisions,
    rate: rateValue,
    projects: { total: count[0]?.total ?? 0, live: count[0]?.live ?? 0 },
  };
}

type Plan = {
  line: number;
  no: string;
  tps: string;
  projectId: string;
  ownerId: string;
  customer: string;
  product: string;
  sales: string | null;
  salesDivisionId: string | null;
  stages: { stage: StageKey; date: string }[];
  dealUsd: number;
  dealRaw: string;
  bant: number[];
  pocStart: string | null;
  pocEnd: string | null;
  notes: string | null;
  createdDate: string;
};

function main() {
  const { positional, outDir } = parseArgs(
    "Pakai: npx tsx scripts/import-funnel.ts <file.csv> <funnel-master.json> [--out <dir>]",
    ".wrangler/import",
  );
  const [csvPath, masterPath] = positional as [string, string];
  const now = Date.now();
  const today = todayJakarta(now);
  const master = readMaster(masterPath);

  const personnelByEmail = new Map(
    master.personnel.map((p) => [p.email.toLowerCase(), p]),
  );
  const actor = personnelByEmail.get(ACTOR_EMAIL);
  if (!actor?.active) {
    throw new Error(`Actor ${ACTOR_EMAIL} tidak ada atau nonaktif.`);
  }
  const divisionByCode = new Map(master.divisions.map((d) => [d.code, d.id]));

  // Master yang sudah ada, plus yang akan dibuat import.
  const productByLower = new Map(
    master.products.map((p) => [p.name.toLowerCase(), { ...p, isNew: false }]),
  );
  const customerByNormalized = new Map(
    master.customers.map((c) => [c.normalized_name, { ...c, isNew: false }]),
  );
  const salesByKey = new Map(
    master.salesPeople.map((s) => [
      `${s.normalized_name}|${s.division_id}`,
      { ...s, isNew: false },
    ]),
  );

  const errors: string[] = [];
  const skipped: string[] = [];
  const plans: Plan[] = [];
  const customerRenames = new Map<string, Set<string>>();
  const salesRenames = new Map<string, Set<string>>();

  const rows = readCsv(csvPath);
  const [header, ...dataRows] = rows;
  if (
    clean(header?.cells[COL.customer]) !== "Customer" ||
    clean(header?.cells[COL.stage]) !== "Stage" ||
    clean(header?.cells[COL.last]) !== "Last Update Activity" ||
    clean(header?.cells[COL.notes]) !== "Notes"
  ) {
    throw new Error("Header CSV berbeda dari yang diharapkan.");
  }

  for (const { line, cells } of dataRows) {
    const tps = clean(cells[COL.tps]);
    const rawCustomer = clean(cells[COL.customer]);
    if (!tps) {
      if (rawCustomer)
        skipped.push(`baris ${line}: ${rawCustomer} (TPS kosong)`);
      continue;
    }
    const fail = (message: string) =>
      errors.push(`baris ${line} [${tps}] ${rawCustomer}: ${message}`);

    // Pemilik
    const email = PERSONNEL_BY_CSV_NAME[tps];
    const owner = email ? personnelByEmail.get(email) : undefined;
    if (!owner?.active || owner.role !== "staff") {
      fail(`TPS tidak dikenal, nonaktif, atau bukan staff (${email ?? "-"}).`);
      continue;
    }

    // Customer
    if (!rawCustomer) {
      fail("customer kosong.");
      continue;
    }
    const customerName = CUSTOMER_ALIASES[rawCustomer] ?? rawCustomer;
    const normalizedCustomer = normalizeName(customerName);
    let customer = customerByNormalized.get(normalizedCustomer);
    if (!customer) {
      customer = {
        id: stableId("funnel-import-customer", normalizedCustomer),
        name: customerName,
        normalized_name: normalizedCustomer,
        created_by: actor.id,
        created_at: now,
        updated_at: now,
        isNew: true,
      };
      customerByNormalized.set(normalizedCustomer, customer);
    }
    if (customer.name !== rawCustomer) {
      const set = customerRenames.get(customer.name) ?? new Set<string>();
      set.add(rawCustomer);
      customerRenames.set(customer.name, set);
    }

    // Produk
    const rawProduct = clean(cells[COL.product]);
    if (!rawProduct) {
      fail("produk kosong.");
      continue;
    }
    const productName = PRODUCT_ALIASES[rawProduct] ?? rawProduct;
    let product = productByLower.get(productName.toLowerCase());
    if (!product) {
      product = {
        id: stableId("funnel-import-product", productName.toLowerCase()),
        name: productName,
        color: "#64748b",
        active: 0,
        isNew: true,
      };
      productByLower.set(productName.toLowerCase(), product);
    }

    // Sales
    const notesExtra: string[] = [];
    const rawSales = clean(cells[COL.sales]);
    const rawDivision = clean(cells[COL.division]);
    let salesId: string | null = null;
    let salesDivisionId: string | null = null;
    if (rawSales) {
      const target: SalesTarget = SALES_ALIASES[
        `${rawDivision || "?"}|${rawSales}`
      ] ?? { name: rawSales, division: rawDivision };
      const divisionId = divisionByCode.get(target.division);
      if (!divisionId) {
        fail(`divisi sales "${rawSales}" kosong atau tidak dikenal.`);
        continue;
      }
      const normalizedSales = normalizeName(target.name);
      const key = `${normalizedSales}|${divisionId}`;
      let sales = salesByKey.get(key);
      if (!sales) {
        sales = {
          id: stableId("funnel-import-sales", key),
          name: target.name,
          normalized_name: normalizedSales,
          division_id: divisionId,
          created_by: actor.id,
          created_at: now,
          updated_at: now,
          isNew: true,
        };
        salesByKey.set(key, sales);
      }
      salesId = sales.id;
      salesDivisionId = sales.division_id;
      const shownAs = `${rawDivision || "?"}|${rawSales}`;
      if (`${target.division}|${sales.name}` !== shownAs) {
        const label = `${sales.name} (${target.division})`;
        const set = salesRenames.get(label) ?? new Set<string>();
        set.add(shownAs);
        salesRenames.set(label, set);
      }
      const salesNote = SALES_NOTES[rawSales];
      if (salesNote) notesExtra.push(salesNote);
    }

    // Stage
    const stageKeys: StageKey[] = [];
    let stageError = false;
    for (const token of clean(cells[COL.stage])
      .split(",")
      .map((t) => clean(t).toLowerCase())
      .filter(Boolean)) {
      const key = STAGE_BY_LABEL[token];
      if (!key) {
        fail(`stage tidak dikenal "${token}".`);
        stageError = true;
        break;
      }
      if (!stageKeys.includes(key)) stageKeys.push(key);
    }
    if (stageError) continue;
    if (stageKeys.includes("close_won") && stageKeys.includes("close_lost")) {
      fail("Close Won dan Close Lost bersamaan.");
      continue;
    }
    stageKeys.sort(
      (a, b) => (STAGE_ORDER.get(a) ?? 0) - (STAGE_ORDER.get(b) ?? 0),
    );

    // Tanggal
    let first: string | null;
    let last: string | null;
    let pocStart: string | null;
    let pocEnd: string | null;
    try {
      first = parseSheetDate(cells[COL.first] ?? "");
      last = parseSheetDate(cells[COL.last] ?? "");
      pocStart = parseSheetDate(cells[COL.pocStart] ?? "");
      pocEnd = parseSheetDate(cells[COL.pocEnd] ?? "");
    } catch (error) {
      fail((error as Error).message);
      continue;
    }
    if (first && last && first > last) {
      [first, last] = [last, first];
    }
    first ??= last;
    last ??= first;
    if (!first || !last) {
      first = UNKNOWN_DATE;
      last = UNKNOWN_DATE;
      if (stageKeys.length > 0) notesExtra.push(UNKNOWN_DATE_NOTE);
    }
    if (pocStart && pocEnd && pocEnd < pocStart) {
      fail(`POC End ${pocEnd} sebelum POC Start ${pocStart}.`);
      continue;
    }
    const top = stageKeys[stageKeys.length - 1];
    const stages = stageKeys.map((stage) => {
      let date = first as string;
      if (stage === top) {
        date = last as string;
      } else if (stage === "poc" && pocStart) {
        date =
          pocStart < (first as string)
            ? (first as string)
            : pocStart > (last as string)
              ? (last as string)
              : pocStart;
      }
      return { stage, date };
    });
    const future = [first, last, pocStart, pocEnd].find((d) => d && d > today);
    if (future) {
      fail(`tanggal ${future} di masa depan.`);
      continue;
    }

    // Deal value
    let deal: { usd: number; note: string | null };
    try {
      deal = parseDealValue(cells[COL.deal] ?? "", master.rate);
    } catch (error) {
      fail((error as Error).message);
      continue;
    }
    if (deal.note) notesExtra.push(deal.note);

    // BANT
    const bant = [COL.bantB, COL.bantA, COL.bantN, COL.bantT].map((col) => {
      const value = clean(cells[col]);
      return value === "25" ? 25 : 0;
    });
    const badBant = [COL.bantB, COL.bantA, COL.bantN, COL.bantT].find(
      (col) => !["", "0", "25"].includes(clean(cells[col])),
    );
    if (badBant !== undefined) {
      fail(`nilai BANT "${clean(cells[badBant])}" bukan 0/25.`);
      continue;
    }

    // Notes: teks asli (baris dipertahankan) + catatan import.
    let sheetNotes = (cells[COL.notes] ?? "").replace(/\r\n/g, "\n").trim();
    if ((sheetNotes.match(/"/g) ?? []).length % 2 === 1) {
      sheetNotes = sheetNotes.replace(/"$/, "").trim();
    }
    const notes = [sheetNotes, ...notesExtra].filter(Boolean).join("\n\n");
    if (notes.length > 5000) {
      fail("notes lebih dari 5000 karakter.");
      continue;
    }

    const no = clean(cells[COL.no]);
    const projectId = stableId(
      "funnel-import-project",
      no,
      customer.normalized_name,
      product.id,
      owner.id,
    );
    plans.push({
      line,
      no,
      tps,
      projectId,
      ownerId: owner.id,
      customer: customer.id,
      product: product.id,
      sales: salesId,
      salesDivisionId:
        salesDivisionId ?? divisionByCode.get(rawDivision) ?? null,
      stages,
      dealUsd: deal.usd,
      dealRaw: clean(cells[COL.deal]),
      bant,
      pocStart,
      pocEnd,
      notes: notes || null,
      createdDate: first,
    });
  }

  if (errors.length > 0) {
    console.error(
      `GAGAL: ${errors.length} baris tidak valid. SQL tidak ditulis.`,
    );
    for (const error of errors) console.error(`  - ${error}`);
    process.exit(1);
  }

  // SQL
  const lines: string[] = [];
  const audits: string[] = [];
  const audit = (
    entity: string,
    entityId: string,
    changes: Record<string, unknown>,
  ) =>
    audits.push(
      insertSql("audit_log", {
        id: stableId("funnel-import-audit", entity, entityId),
        actor_personnel_id: actor.id,
        source: "manual",
        entity,
        entity_id: entityId,
        action: "create",
        changes_json: JSON.stringify({
          ...changes,
          import: "csv-spreadsheet-2026-11",
        }),
        at: now,
      }),
    );
  const rollbackIds = {
    products: [] as string[],
    customers: [] as string[],
    sales: [] as string[],
    projects: [] as string[],
    stages: [] as string[],
  };

  const newProducts = [...productByLower.values()].filter((p) => p.isNew);
  for (const p of newProducts) {
    lines.push(
      insertSql("products", {
        id: p.id,
        name: p.name,
        color: p.color,
        active: false,
        created_at: now,
        updated_at: now,
      }),
    );
    audit("product", p.id, {
      after: { name: p.name, color: p.color, active: false },
    });
    rollbackIds.products.push(p.id);
  }
  const newCustomers = [...customerByNormalized.values()].filter(
    (c) => c.isNew,
  );
  for (const c of newCustomers) {
    lines.push(
      insertSql("customers", {
        id: c.id,
        name: c.name,
        normalized_name: c.normalized_name,
        created_by: c.created_by,
        created_at: c.created_at,
        updated_at: c.updated_at,
      }),
    );
    audit("customer", c.id, {
      after: { name: c.name, normalized_name: c.normalized_name },
    });
    rollbackIds.customers.push(c.id);
  }
  const newSales = [...salesByKey.values()].filter((s) => s.isNew);
  for (const s of newSales) {
    lines.push(
      insertSql("sales_people", {
        id: s.id,
        name: s.name,
        normalized_name: s.normalized_name,
        division_id: s.division_id,
        created_by: s.created_by,
        created_at: s.created_at,
        updated_at: s.updated_at,
      }),
    );
    audit("sales_person", s.id, {
      after: {
        name: s.name,
        normalized_name: s.normalized_name,
        division_id: s.division_id,
      },
    });
    rollbackIds.sales.push(s.id);
  }

  for (const plan of plans as Plan[]) {
    const state = deriveStageState(plan.stages);
    const createdAt = jakartaDayStartMs(plan.createdDate);
    lines.push(
      insertSql("projects", {
        id: plan.projectId,
        customer_id: plan.customer,
        owner_id: plan.ownerId,
        sales_person_id: plan.sales,
        sales_division_id: plan.salesDivisionId,
        deal_value_usd: plan.dealUsd,
        bant_budget: plan.bant[0] ?? 0,
        bant_authority: plan.bant[1] ?? 0,
        bant_need: plan.bant[2] ?? 0,
        bant_timeline: plan.bant[3] ?? 0,
        poc_start: plan.pocStart,
        poc_end: plan.pocEnd,
        poc_result: null,
        notes: plan.notes,
        current_stage: state.current_stage,
        is_closed: state.is_closed,
        created_by: actor.id,
        created_at: createdAt,
        updated_at: now,
        deleted_at: null,
      }),
    );
    lines.push(
      insertSql("project_products", {
        project_id: plan.projectId,
        product_id: plan.product,
      }),
    );
    audit("project", plan.projectId, {
      after: {
        customer_id: plan.customer,
        owner_id: plan.ownerId,
        sales_person_id: plan.sales,
        sales_division_id: plan.salesDivisionId,
        deal_value_usd: plan.dealUsd,
        bant_budget: plan.bant[0] ?? 0,
        bant_authority: plan.bant[1] ?? 0,
        bant_need: plan.bant[2] ?? 0,
        bant_timeline: plan.bant[3] ?? 0,
        poc_start: plan.pocStart,
        poc_end: plan.pocEnd,
        poc_result: null,
        notes: plan.notes,
        product_ids: [plan.product],
        sheet_no: plan.no,
      },
    });
    rollbackIds.projects.push(plan.projectId);
    for (const { stage, date } of plan.stages) {
      const stageId = stableId("funnel-import-stage", plan.projectId, stage);
      lines.push(
        insertSql("project_stages", {
          id: stageId,
          project_id: plan.projectId,
          stage,
          date,
          created_by: actor.id,
          created_at: now,
        }),
      );
      audit("project_stage", stageId, {
        project_id: plan.projectId,
        stage,
        date,
      });
      rollbackIds.stages.push(stageId);
    }
  }

  const list = (ids: string[]) =>
    ids.length > 0 ? ids.map((id) => sqlValue(id)).join(",\n  ") : "''";
  const allIds = [
    ...rollbackIds.products,
    ...rollbackIds.customers,
    ...rollbackIds.sales,
    ...rollbackIds.projects,
    ...rollbackIds.stages,
  ];
  const rollback = [
    `-- Menghapus semua baris hasil funnel.sql beserta audit-nya.`,
    `DELETE FROM audit_log WHERE entity_id IN (\n  ${list(allIds)}\n) AND changes_json LIKE '%csv-spreadsheet-2026-11%';`,
    `DELETE FROM project_stages WHERE project_id IN (\n  ${list(rollbackIds.projects)}\n);`,
    `DELETE FROM project_products WHERE project_id IN (\n  ${list(rollbackIds.projects)}\n);`,
    `DELETE FROM projects WHERE id IN (\n  ${list(rollbackIds.projects)}\n);`,
    `DELETE FROM sales_people WHERE id IN (\n  ${list(rollbackIds.sales)}\n);`,
    `DELETE FROM customers WHERE id IN (\n  ${list(rollbackIds.customers)}\n);`,
    `DELETE FROM products WHERE id IN (\n  ${list(rollbackIds.products)}\n);`,
  ];

  const localMaster = [
    ...master.personnel.map((p) =>
      insertSql("personnel", {
        id: p.id,
        email: p.email,
        full_name: p.full_name,
        short_name: p.short_name,
        title: p.title,
        role: p.role,
        is_admin: Number(p.is_admin),
        active: Number(p.active),
        created_at: now,
        updated_at: now,
      }),
    ),
    ...master.products.map((p) =>
      insertSql("products", {
        id: p.id,
        name: p.name,
        color: p.color,
        active: Number(p.active),
        created_at: now,
        updated_at: now,
      }),
    ),
    ...master.customers.map((c) => insertSql("customers", c)),
    ...master.salesPeople.map((s) => insertSql("sales_people", s)),
    `INSERT OR REPLACE INTO app_settings (key, value_json, updated_at, updated_by) VALUES ('usd_idr_rate', ${sqlValue(JSON.stringify(master.rate))}, ${now}, NULL);`,
  ];

  mkdirSync(outDir, { recursive: true });
  writeFileSync(
    join(outDir, "funnel.sql"),
    `-- Import ${plans.length} project Funnel dari CSV (${new Date(now).toISOString()}).\n${lines.join("\n")}\n${audits.join("\n")}\n`,
  );
  writeFileSync(
    join(outDir, "funnel-rollback.sql"),
    `${rollback.join("\n")}\n`,
  );
  writeFileSync(
    join(outDir, "funnel-local-master.sql"),
    `${localMaster.join("\n")}\n`,
  );

  // Laporan
  const typed = plans as Plan[];
  const count = <T>(items: T[], key: (item: T) => string) => {
    const map = new Map<string, number>();
    for (const item of items) map.set(key(item), (map.get(key(item)) ?? 0) + 1);
    return [...map].sort((a, b) => b[1] - a[1]);
  };
  const productName = new Map(
    [...productByLower.values()].map((p) => [p.id, p.name]),
  );
  console.log(`Hari ini (Jakarta): ${today}, kurs USD: Rp${master.rate}`);
  console.log(
    `Project di produksi sekarang: ${master.projects.total} (belum dihapus ${master.projects.live})`,
  );
  console.log(`Diimport: ${plans.length} project. Dilewati:`);
  for (const s of skipped) console.log(`  - ${s}`);
  console.log("\nPer TPS:");
  for (const [tps, n] of count(typed, (p) => p.tps)) {
    console.log(`  ${tps.padEnd(24)} ${n}`);
  }
  console.log("\nPer produk:");
  for (const [name, n] of count(
    typed,
    (p) => productName.get(p.product) ?? "?",
  )) {
    console.log(`  ${name.padEnd(24)} ${n}`);
  }
  console.log(
    `\nProduk baru (nonaktif): ${newProducts.map((p) => p.name).join(", ") || "-"}`,
  );
  console.log(
    `Customer: ${customerByNormalized.size - master.customers.length} baru, ${
      new Set(typed.map((p) => p.customer)).size
    } dipakai`,
  );
  console.log(
    `Sales: ${newSales.length} baru, ${new Set(typed.map((p) => p.sales).filter(Boolean)).size} dipakai, project tanpa sales ${
      typed.filter((p) => !p.sales).length
    }`,
  );
  const states = typed.map((p) => deriveStageState(p.stages));
  console.log(
    `\nStatus: open ${states.filter((s) => !s.is_closed).length}, won ${
      typed.filter((p) => p.stages.some((s) => s.stage === "close_won")).length
    }, lost ${typed.filter((p) => p.stages.some((s) => s.stage === "close_lost")).length}`,
  );
  console.log(
    `Tanggal tidak diketahui (${UNKNOWN_DATE}): ${
      typed.filter((p) => p.notes?.includes(UNKNOWN_DATE_NOTE)).length
    } project`,
  );
  console.log(
    `Total deal value: $${typed.reduce((sum, p) => sum + p.dealUsd, 0).toLocaleString("en-US")}`,
  );
  const customerName = new Map(
    [...customerByNormalized.values()].map((c) => [c.id, c.name]),
  );
  console.log("\n10 deal value terbesar:");
  for (const p of [...typed]
    .sort((a, b) => b.dealUsd - a.dealUsd)
    .slice(0, 10)) {
    console.log(
      `  baris ${p.line}: $${p.dealUsd.toLocaleString("en-US")} ← "${p.dealRaw}" ${customerName.get(p.customer)} (${p.tps})`,
    );
  }
  console.log("\nCustomer dibakukan:");
  for (const [name, raws] of customerRenames) {
    console.log(`  ${name} ← ${[...raws].join(" | ")}`);
  }
  console.log("\nSales dibakukan:");
  for (const [name, raws] of salesRenames) {
    console.log(`  ${name} ← ${[...raws].join(" | ")}`);
  }
  console.log("\nDeal value khusus:");
  for (const p of typed) {
    const note = p.notes
      ?.split("\n")
      .find((l) => l.startsWith("[import] Deal"));
    if (note)
      console.log(`  baris ${p.line}: ${note.slice(29)} → $${p.dealUsd}`);
  }
  console.log(
    `\nFile ditulis ke ${outDir}: funnel.sql, funnel-rollback.sql, funnel-local-master.sql`,
  );
}

main();
