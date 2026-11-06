// Import training dan sertifikasi dari CSV spreadsheet lama ke D1.
//
// Script ini TIDAK menulis ke database. Ia membaca CSV dan data master
// (personnel, products) hasil `wrangler d1 execute --json`, memvalidasi tiap
// baris dengan aturan yang sama dengan app, lalu menulis file SQL:
//
//   <out>/certifications.sql  INSERT OR IGNORE certifications + audit_log
//   <out>/rollback.sql        DELETE baris yang dibuat file di atas
//   <out>/local-master.sql    personnel + products untuk uji di D1 lokal
//
// ID dihitung deterministik dari isi baris, jadi file SQL aman dijalankan ulang.
//
// Pemakaian:
//   npx wrangler d1 execute tpsone-db --remote --json --command "<MASTER_QUERY>" > .wrangler/import/master.json
//   npx tsx scripts/import-certifications.ts <file.csv> .wrangler/import/master.json [--out .wrangler/import]
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { todayJakarta } from "../shared/dates";
import {
  type CertificationKind,
  type CertificationStatus,
  certificationCreateSchema,
  FINISHED_STATUSES,
} from "../shared/schemas/certification";

/** Query master yang dipakai untuk membuat `master.json`. */
export const MASTER_QUERY =
  "SELECT id, email, full_name, short_name, title, role, is_admin, active FROM personnel; SELECT id, name, color, active FROM products";

/** Akun yang tercatat sebagai pelaku di audit_log. */
const ACTOR_EMAIL = "rizki.soeharto@berca.co.id";

/** Nama TPS di CSV → email personnel di dashboard. */
const PERSONNEL_BY_CSV_NAME: Record<string, string> = {
  "Zoni Chandra": "zoni.chandra@berca.co.id",
  "Sandika Virgo": "sandika.virgo@berca.co.id",
  "Rizki Roihan Soeharto": "rizki.soeharto@berca.co.id",
  "M. Syawalludin": "muhammad.syawalludin@berca.co.id",
  "M. Adenan": "adenan.palamani@berca.co.id",
  "Imam CS": "imam.setiadi@berca.co.id",
  "Endra YP": "endra.prasetyo@berca.co.id",
  "B Gunawan": "bambang.gunawan@berca.co.id",
};

/** Nama produk di CSV yang berbeda dengan nama di dashboard. */
const PRODUCT_ALIASES: Record<string, string> = {
  VMware: "VMware by Broadcom",
  ManageEngine: "Manage Engine",
};

/** Ejaan vendor (penerbit) yang diseragamkan. */
const ISSUER_ALIASES: Record<string, string> = {
  PearsonVue: "Pearson VUE",
  PersonVue: "Pearson VUE",
  Pearson: "Pearson VUE",
};

/**
 * Koreksi tanggal per baris (keputusan user 2026-11-06): tahun 2027 di dua
 * training M. Syawalludin adalah typo 2026. Key `TPS|nama`.
 */
const DATE_FIXES: Record<string, { from: string; to: string }> = {
  "M. Syawalludin|Sangfor & Veeam: Accelerating VMware Modernization and Data Protection":
    { from: "2027-08-27", to: "2026-08-27" },
  "M. Syawalludin|Inside VMware Cloud Foundation 9.1: From Architecture to Operations":
    { from: "2027-08-20", to: "2026-08-20" },
};

type MasterPersonnel = {
  id: string;
  email: string;
  full_name: string;
  short_name: string;
  title: string | null;
  role: string;
  is_admin: number;
  active: number;
};
type MasterProduct = {
  id: string;
  name: string;
  color: string;
  active: number;
};

type Record_ = {
  line: number;
  tps: string;
  email: string;
  personnelId: string;
  issuer: string;
  productId: string | null;
  productName: string | null;
  name: string;
  kind: CertificationKind;
  status: CertificationStatus;
  date: string;
  expiry: string | null;
  notes: string[];
};

const MONTHS: Record<string, number> = {
  january: 1,
  february: 2,
  march: 3,
  april: 4,
  may: 5,
  june: 6,
  july: 7,
  august: 8,
  september: 9,
  october: 10,
  november: 11,
  december: 12,
};

/** Parser CSV minimal: kutip ganda, kutip escaped, newline di dalam kutip. */
export function parseCsv(text: string): { line: number; cells: string[] }[] {
  const rows: { line: number; cells: string[] }[] = [];
  let cells: string[] = [];
  let field = "";
  let quoted = false;
  let line = 1;
  let rowStart = 1;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') {
        field += '"';
        i++;
      } else if (c === '"') {
        quoted = false;
      } else {
        if (c === "\n") line++;
        field += c;
      }
    } else if (c === '"') {
      quoted = true;
    } else if (c === ",") {
      cells.push(field);
      field = "";
    } else if (c === "\n" || c === "\r") {
      if (c === "\r" && text[i + 1] === "\n") i++;
      cells.push(field);
      rows.push({ line: rowStart, cells });
      cells = [];
      field = "";
      line++;
      rowStart = line;
    } else {
      field += c;
    }
  }
  if (field || cells.length > 0) {
    cells.push(field);
    rows.push({ line: rowStart, cells });
  }
  return rows;
}

/** "1 May 2026" → "2026-05-01". String kosong → null. */
export function parseCsvDate(value: string): string | null {
  const text = value.trim();
  if (!text) return null;
  const match = text.match(/^(\d{1,2}) ([A-Za-z]+) (\d{4})$/);
  const month = match ? MONTHS[match[2]?.toLowerCase() ?? ""] : undefined;
  if (!match || !month) {
    throw new Error(`Tanggal tidak terbaca: "${value}"`);
  }
  return `${match[3]}-${String(month).padStart(2, "0")}-${match[1]?.padStart(2, "0")}`;
}

/** Spasi dan newline beruntun jadi satu spasi. */
function clean(value: string): string {
  return value.replace(/\s+/g, " ").trim();
}

/** ID berbentuk UUID dari hash isi, supaya import aman diulang. */
function stableId(...parts: string[]): string {
  const hex = createHash("sha256").update(parts.join("\u0000")).digest("hex");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20, 32)}`;
}

function sqlString(value: string | null): string {
  return value === null ? "NULL" : `'${value.replaceAll("'", "''")}'`;
}

/** Membaca output `wrangler d1 execute --json` (UTF-8 atau UTF-16 dari PowerShell). */
function readMaster(path: string) {
  const buffer = readFileSync(path);
  const text =
    buffer[0] === 0xff && buffer[1] === 0xfe
      ? buffer.toString("utf16le")
      : buffer.toString("utf8");
  const json = JSON.parse(text.replace(/^﻿/, "").trim()) as {
    results: Record<string, unknown>[];
  }[];
  const [personnelResult, productResult] = json;
  if (!personnelResult || !productResult) {
    throw new Error(
      "master.json harus berisi 2 hasil: personnel lalu products.",
    );
  }
  return {
    personnel: personnelResult.results as MasterPersonnel[],
    products: productResult.results as MasterProduct[],
  };
}

function main() {
  const args = process.argv.slice(2);
  const outIndex = args.indexOf("--out");
  const outDir = outIndex >= 0 ? args[outIndex + 1] : ".wrangler/import";
  const [csvPath, masterPath] =
    outIndex >= 0
      ? args.filter((_, i) => i !== outIndex && i !== outIndex + 1)
      : args;
  if (!csvPath || !masterPath || !outDir) {
    console.error(
      "Pakai: npx tsx scripts/import-certifications.ts <file.csv> <master.json> [--out <dir>]",
    );
    process.exit(2);
  }

  const now = Date.now();
  const today = todayJakarta(now);
  const master = readMaster(masterPath);
  const personnelByEmail = new Map(
    master.personnel.map((p) => [p.email.toLowerCase(), p]),
  );
  const productByName = new Map(
    master.products.map((p) => [p.name.toLowerCase(), p]),
  );
  const actor = personnelByEmail.get(ACTOR_EMAIL);
  if (!actor?.active) {
    throw new Error(`Actor ${ACTOR_EMAIL} tidak ada atau nonaktif.`);
  }

  const text = readFileSync(csvPath, "utf8").replace(/^﻿/, "");
  const [header, ...rows] = parseCsv(text);
  const expectedHeader = [
    "Month",
    "TPS",
    "Vendor",
    "Product",
    "Training Name or Certification Name",
    "Training / Certification",
    "Status",
    "Date",
    "Expiry",
    "Notes",
    "Reporting Month Key",
  ];
  if (header?.cells.map(clean).join("|") !== expectedHeader.join("|")) {
    throw new Error(`Header CSV berbeda: ${header?.cells.join(", ")}`);
  }

  const errors: string[] = [];
  const records: Record_[] = [];
  let skippedBlank = 0;

  for (const { line, cells } of rows) {
    if (cells.every((c) => !c.trim())) {
      skippedBlank++;
      continue;
    }
    const [, tpsRaw, vendorRaw, productRaw, nameRaw, kindRaw, statusRaw] =
      cells;
    const tps = clean(tpsRaw ?? "");
    const vendor = clean(vendorRaw ?? "");
    const csvProduct = clean(productRaw ?? "");
    const name = clean(nameRaw ?? "");
    const notes: string[] = [];
    const fail = (message: string) =>
      errors.push(`baris ${line} [${tps}] ${name}: ${message}`);

    const email = PERSONNEL_BY_CSV_NAME[tps];
    const person = email ? personnelByEmail.get(email) : undefined;
    if (!email) {
      fail(`TPS "${tps}" tidak ada di mapping PERSONNEL_BY_CSV_NAME.`);
      continue;
    }
    if (!person?.active) {
      fail(`personnel ${email} tidak ada atau nonaktif di dashboard.`);
      continue;
    }

    const kind = clean(kindRaw ?? "").toLowerCase() as CertificationKind;
    let status = clean(statusRaw ?? "").toLowerCase() as CertificationStatus;
    if (kind === "certification" && status === "done") {
      status = "pass";
      notes.push("status Done → Pass");
    }

    let date: string | null;
    let expiry: string | null;
    try {
      date = parseCsvDate(cells[7] ?? "");
      expiry = parseCsvDate(cells[8] ?? "");
    } catch (error) {
      fail((error as Error).message);
      continue;
    }
    const fix = DATE_FIXES[`${tps}|${name}`];
    if (fix && date === fix.from) {
      date = fix.to;
      notes.push(`tanggal ${fix.from} → ${fix.to}`);
    }
    if (!date) {
      fail("tanggal kosong.");
      continue;
    }

    // Produk: hanya yang terdaftar di dashboard. Yang tidak terdaftar masuk ke
    // penerbit sebagai "<Produk> - <Vendor>" (keputusan user 2026-11-06).
    const productName = PRODUCT_ALIASES[csvProduct] ?? csvProduct;
    const product = productName
      ? productByName.get(productName.toLowerCase())
      : undefined;
    const issuerVendor = ISSUER_ALIASES[vendor] ?? vendor;
    let issuer: string;
    if (product) {
      issuer = issuerVendor || product.name;
    } else {
      issuer =
        !issuerVendor || issuerVendor.toLowerCase() === csvProduct.toLowerCase()
          ? csvProduct
          : `${csvProduct} - ${issuerVendor}`;
      if (csvProduct) notes.push(`produk "${csvProduct}" tidak terdaftar`);
    }
    if (product && !product.active) {
      notes.push(`produk "${product.name}" nonaktif`);
    }

    const parsed = certificationCreateSchema.safeParse({
      personnel_id: person.id,
      issuer,
      product_id: product?.id ?? null,
      name,
      kind,
      status,
      date,
      expiry,
    });
    if (!parsed.success) {
      fail(
        parsed.error.issues
          .map((i) => `${i.path.join(".")}: ${i.message}`)
          .join("; "),
      );
      continue;
    }
    const value = parsed.data;
    if (
      (FINISHED_STATUSES as readonly string[]).includes(value.status) &&
      value.date > today
    ) {
      fail(`tanggal ${value.date} di masa depan untuk status selesai.`);
      continue;
    }

    records.push({
      line,
      tps,
      email,
      personnelId: person.id,
      issuer: value.issuer,
      productId: value.product_id ?? null,
      productName: product?.name ?? null,
      name: value.name,
      kind: value.kind,
      status: value.status,
      date: value.date,
      expiry: value.expiry ?? null,
      notes,
    });
  }

  // Duplikat: orang, tipe, nama, dan tanggal sama. Simpan yang punya expiry.
  const unique = new Map<string, Record_>();
  const duplicates: string[] = [];
  for (const record of records) {
    const key = [
      record.email,
      record.kind,
      record.name.toLowerCase(),
      record.date,
    ].join("|");
    const existing = unique.get(key);
    if (!existing) {
      unique.set(key, record);
      continue;
    }
    const keep = existing.expiry || !record.expiry ? existing : record;
    const drop = keep === existing ? record : existing;
    unique.set(key, keep);
    duplicates.push(
      `baris ${drop.line} dibuang (duplikat baris ${keep.line}): [${drop.tps}] ${drop.name}`,
    );
  }
  const finalRecords = [...unique.values()];

  if (errors.length > 0) {
    console.error(
      `GAGAL: ${errors.length} baris tidak valid. SQL tidak ditulis.`,
    );
    for (const error of errors) console.error(`  - ${error}`);
    process.exit(1);
  }

  // SQL
  const certLines: string[] = [];
  const auditLines: string[] = [];
  const ids: string[] = [];
  for (const r of finalRecords) {
    const id = stableId("cert-import", r.email, r.kind, r.name, r.date);
    ids.push(id);
    certLines.push(
      `INSERT OR IGNORE INTO certifications (id, personnel_id, issuer, product_id, name, kind, status, date, expiry, created_at, updated_at) VALUES (${[
        sqlString(id),
        sqlString(r.personnelId),
        sqlString(r.issuer),
        sqlString(r.productId),
        sqlString(r.name),
        sqlString(r.kind),
        sqlString(r.status),
        sqlString(r.date),
        sqlString(r.expiry),
        now,
        now,
      ].join(", ")});`,
    );
    const changes = JSON.stringify({
      after: {
        personnel_id: r.personnelId,
        issuer: r.issuer,
        product_id: r.productId,
        name: r.name,
        kind: r.kind,
        status: r.status,
        date: r.date,
        expiry: r.expiry,
      },
      import: "csv-spreadsheet-2026-11",
    });
    auditLines.push(
      `INSERT OR IGNORE INTO audit_log (id, actor_personnel_id, source, entity, entity_id, action, changes_json, at) VALUES (${[
        sqlString(stableId("cert-import-audit", id)),
        sqlString(actor.id),
        "'manual'",
        "'certification'",
        sqlString(id),
        "'create'",
        sqlString(changes),
        now,
      ].join(", ")});`,
    );
  }

  const idList = ids.map(sqlString).join(",\n  ");
  const masterLines = [
    ...master.personnel.map(
      (p) =>
        `INSERT OR IGNORE INTO personnel (id, email, full_name, short_name, title, role, is_admin, active, created_at, updated_at) VALUES (${[
          sqlString(p.id),
          sqlString(p.email),
          sqlString(p.full_name),
          sqlString(p.short_name),
          sqlString(p.title),
          sqlString(p.role),
          Number(p.is_admin),
          Number(p.active),
          now,
          now,
        ].join(", ")});`,
    ),
    ...master.products.map(
      (p) =>
        `INSERT OR IGNORE INTO products (id, name, color, active, created_at, updated_at) VALUES (${[
          sqlString(p.id),
          sqlString(p.name),
          sqlString(p.color),
          Number(p.active),
          now,
          now,
        ].join(", ")});`,
    ),
  ];

  mkdirSync(outDir, { recursive: true });
  writeFileSync(
    join(outDir, "certifications.sql"),
    `-- Import ${finalRecords.length} training/sertifikasi dari CSV (${new Date(now).toISOString()}).\n${certLines.join("\n")}\n${auditLines.join("\n")}\n`,
  );
  writeFileSync(
    join(outDir, "rollback.sql"),
    `-- Menghapus ${ids.length} baris hasil certifications.sql beserta audit-nya.\nDELETE FROM audit_log WHERE entity = 'certification' AND entity_id IN (\n  ${idList}\n);\nDELETE FROM certifications WHERE id IN (\n  ${idList}\n);\n`,
  );
  writeFileSync(
    join(outDir, "local-master.sql"),
    `${masterLines.join("\n")}\n`,
  );

  // Laporan
  const perTps = new Map<string, number>();
  for (const r of finalRecords) {
    perTps.set(r.tps, (perTps.get(r.tps) ?? 0) + 1);
  }
  const issuers = new Map<string, number>();
  for (const r of finalRecords) {
    issuers.set(r.issuer, (issuers.get(r.issuer) ?? 0) + 1);
  }
  console.log(`Hari ini (Jakarta): ${today}`);
  console.log(
    `Baris CSV: ${rows.length} (kosong ${skippedBlank}), valid ${records.length}, duplikat ${duplicates.length}, diimport ${finalRecords.length}`,
  );
  console.log("\nPer TPS:");
  for (const [tps, count] of perTps) {
    console.log(
      `  ${tps.padEnd(24)} → ${PERSONNEL_BY_CSV_NAME[tps]}  ${count}`,
    );
  }
  console.log("\nDuplikat:");
  for (const d of duplicates) console.log(`  - ${d}`);
  console.log("\nPenyesuaian:");
  for (const r of finalRecords) {
    if (r.notes.length > 0) {
      console.log(
        `  baris ${r.line} [${r.tps}] ${r.name}: ${r.notes.join("; ")}`,
      );
    }
  }
  console.log("\nPenerbit:");
  for (const [issuer, count] of [...issuers].sort()) {
    console.log(`  ${issuer} (${count})`);
  }
  console.log(
    `\nTanpa produk: ${finalRecords.filter((r) => !r.productId).length}, dengan produk: ${finalRecords.filter((r) => r.productId).length}`,
  );
  console.log(
    `\nFile ditulis ke ${outDir}: certifications.sql, rollback.sql, local-master.sql`,
  );
}

main();
