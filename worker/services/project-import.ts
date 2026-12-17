// Import project Funnel dari XLSX/CSV.
//
// Alur: browser membaca file dan mengirim sel sebagai teks →
// `previewImport` memvalidasi setiap baris dan mencari project yang cocok
// (customer + pemilik + minimal satu produk sama di tim tujuan) tanpa menulis
// apa pun → pengguna memilih aksi → `commitImport` memvalidasi ulang per
// potongan (maks 50 baris) lalu menyimpan lewat `createProject` /
// `updateProject`, sehingga aturan izin, produk, stage, dan audit sama
// persis dengan form biasa.
//
// Update hanya MENAMBAH stage dan produk dari file (tidak menghapus riwayat
// yang ada). Import tidak bergabung otomatis ke deal divisi lain (`link: new`).

import { and, eq, inArray, isNull } from "drizzle-orm";
import {
  DEAL_REG_MAX,
  type DealType,
  DISTRIBUTOR_MAX,
  parseDealType,
  parseTargetClose,
} from "../../shared/deal-fields";
import { formatDealValue } from "../../shared/format";
import {
  FUNNEL_STATUS_LABELS,
  type FunnelStatus,
} from "../../shared/funnel-status";
import { normalizeName } from "../../shared/normalize";
import {
  type ImportRawRow,
  parseBant,
  parseCurrency,
  parseDate,
  parseDealValue,
  parseFunnelStatus,
  parseList,
  parsePocResult,
  parseStages,
} from "../../shared/project-import";
import {
  type DealCurrency,
  isPocRangeValid,
  NOTES_MAX,
  type PocResult,
  type ProjectCreateInput,
} from "../../shared/schemas/project";
import type {
  ImportCommitInput,
  ImportPreviewInput,
} from "../../shared/schemas/project-import";
import { type StageKey, stageOf } from "../../shared/stages";
import type {
  ImportCommitResponse,
  ImportCommitResult,
  ImportPreviewResponse,
  ImportRowResult,
} from "../../shared/types";
import { chunkRows } from "../db/bulk";
import { schema } from "../db/client";
import { AppError } from "../errors";
import { canAssignOwner, canCreateInTenant, canManageOthers } from "../policy";
import type { ServiceCtx } from "./context";
import { findOrCreateCustomer } from "./customers";
import { createProject, getProject, updateProject } from "./projects";
import { findOrCreateSalesPerson } from "./sales-people";
import { resolveWriteTenant, roleIn } from "./tenant-scope";

const {
  customers,
  personnel,
  personnelProducts,
  products,
  projectProducts,
  projects,
  salesDivisions,
  salesPeople,
  tenantMembers,
  tenants,
} = schema;

type Member = { id: string; shortName: string; fullName: string };
type SalesRow = { id: string; divisionId: string; divisionCode: string };

/** Data referensi tim tujuan, dimuat sekali per request. */
type Lookup = {
  tenantId: string;
  members: Map<string, Member>;
  products: Map<string, { id: string; name: string }>;
  held: Map<string, Set<string>>;
  customers: Map<string, string>;
  sales: Map<string, SalesRow[]>;
  divisions: Map<string, { id: string; active: boolean }>;
};

/** Baris yang sudah lolos validasi, siap disimpan. */
type ResolvedRow = {
  customerName: string;
  customerId: string | null;
  owner: Member;
  productIds: string[];
  productNames: string[];
  salesName: string;
  salesId: string | null;
  salesDivisionId: string | null;
  dealValue: number;
  dealCurrency: DealCurrency;
  bant: { budget: 0 | 25; authority: 0 | 25; need: 0 | 25; timeline: 0 | 25 };
  pocStart: string | null;
  pocEnd: string | null;
  pocResult: PocResult | null;
  stages: StageKey[];
  funnelStatus: FunnelStatus | null;
  /** Kolom deal PS. `undefined` = kolom kosong (update tidak menimpa). */
  dealType: DealType | undefined;
  targetCloseMonth: string | undefined;
  distributor: string | undefined;
  dealReg: string | undefined;
  notes: string | null;
};

type Resolution = {
  row: ResolvedRow | null;
  errors: string[];
  notes: string[];
};

function resolveTenant(ctx: ServiceCtx, tenantId: string | undefined): string {
  const id = resolveWriteTenant(ctx, tenantId);
  if (!canCreateInTenant(ctx.actor, roleIn(ctx, id))) {
    throw new AppError(
      "forbidden",
      "Anda tidak dapat menambah project di tim ini.",
    );
  }
  return id;
}

/** Nilai unik yang tidak kosong dari satu kolom semua baris. */
function distinct(rows: ImportRawRow[], pick: (row: ImportRawRow) => string[]) {
  return [...new Set(rows.flatMap(pick).filter(Boolean))];
}

async function loadLookup(
  ctx: ServiceCtx,
  tenantId: string,
  rows: ImportRawRow[],
): Promise<Lookup> {
  const memberRows = await ctx.db
    .select({
      id: personnel.id,
      email: personnel.email,
      shortName: personnel.shortName,
      fullName: personnel.fullName,
    })
    .from(tenantMembers)
    .innerJoin(personnel, eq(personnel.id, tenantMembers.personnelId))
    .innerJoin(tenants, eq(tenants.id, tenantMembers.tenantId))
    .where(
      and(
        eq(tenantMembers.tenantId, tenantId),
        eq(tenantMembers.active, true),
        eq(tenants.status, "active"),
        eq(personnel.active, true),
        eq(personnel.role, "staff"),
      ),
    );
  const productRows = await ctx.db
    .select({ id: products.id, name: products.name })
    .from(products)
    .where(and(eq(products.tenantId, tenantId), eq(products.active, true)));
  const heldRows = await ctx.db
    .select({
      personnelId: personnelProducts.personnelId,
      productId: personnelProducts.productId,
    })
    .from(personnelProducts)
    .where(eq(personnelProducts.tenantId, tenantId));

  const customerNames = distinct(rows, (r) =>
    r.customer?.trim() ? [normalizeName(r.customer)] : [],
  );
  const customerMap = new Map<string, string>();
  for (const chunk of chunkRows(customerNames, 1)) {
    const found = await ctx.db
      .select({ id: customers.id, normalized: customers.normalizedName })
      .from(customers)
      .where(inArray(customers.normalizedName, chunk));
    for (const row of found) customerMap.set(row.normalized, row.id);
  }

  const salesNames = distinct(rows, (r) =>
    r.sales?.trim() ? [normalizeName(r.sales)] : [],
  );
  const salesMap = new Map<string, SalesRow[]>();
  for (const chunk of chunkRows(salesNames, 1)) {
    const found = await ctx.db
      .select({
        id: salesPeople.id,
        normalized: salesPeople.normalizedName,
        divisionId: salesPeople.divisionId,
        divisionCode: salesDivisions.code,
      })
      .from(salesPeople)
      .innerJoin(salesDivisions, eq(salesDivisions.id, salesPeople.divisionId))
      .where(inArray(salesPeople.normalizedName, chunk));
    for (const row of found) {
      const list = salesMap.get(row.normalized) ?? [];
      list.push({
        id: row.id,
        divisionId: row.divisionId,
        divisionCode: row.divisionCode,
      });
      salesMap.set(row.normalized, list);
    }
  }
  const divisionRows = await ctx.db
    .select({
      id: salesDivisions.id,
      code: salesDivisions.code,
      active: salesDivisions.active,
    })
    .from(salesDivisions);

  const held = new Map<string, Set<string>>();
  for (const row of heldRows) {
    const set = held.get(row.personnelId) ?? new Set<string>();
    set.add(row.productId);
    held.set(row.personnelId, set);
  }
  return {
    tenantId,
    members: new Map(
      memberRows.map((m) => [
        m.email.toLowerCase(),
        { id: m.id, shortName: m.shortName, fullName: m.fullName },
      ]),
    ),
    products: new Map(
      productRows.map((p) => [
        p.name.toLowerCase(),
        { id: p.id, name: p.name },
      ]),
    ),
    held,
    customers: customerMap,
    sales: salesMap,
    divisions: new Map(
      divisionRows.map((d) => [
        d.code.toLowerCase(),
        { id: d.id, active: d.active },
      ]),
    ),
  };
}

/** Validasi satu baris terhadap data tim tujuan dan hak actor. */
function resolveRow(
  ctx: ServiceCtx,
  lookup: Lookup,
  raw: ImportRawRow,
): Resolution {
  const errors: string[] = [];
  const notes: string[] = [];

  const customerName = (raw.customer ?? "").trim();
  if (!customerName) errors.push("Customer wajib diisi.");
  const customerId = customerName
    ? (lookup.customers.get(normalizeName(customerName)) ?? null)
    : null;
  if (customerName && !customerId) {
    notes.push(`Customer baru "${customerName}" akan dibuat.`);
  }

  const email = (raw.owner_email ?? "").trim().toLowerCase();
  const owner = email ? lookup.members.get(email) : undefined;
  if (!email) {
    errors.push("Email pemilik wajib diisi.");
  } else if (!owner) {
    errors.push(`${email} bukan staff aktif di tim ini.`);
  } else if (!canManageOthers(ctx.actor, ctx.org)) {
    if (owner.id !== ctx.actor.personnelId) {
      errors.push("Anda hanya bisa mengimpor project atas nama sendiri.");
    }
  } else if (
    !canAssignOwner(ctx.actor, roleIn(ctx, lookup.tenantId), ctx.org, owner.id)
  ) {
    errors.push(`${email} bukan Anda atau bawahan Anda.`);
  }

  const productNames = parseList(raw.products);
  const productIds: string[] = [];
  const resolvedNames: string[] = [];
  if (productNames.length === 0) errors.push("Produk wajib diisi.");
  for (const name of productNames) {
    const product = lookup.products.get(name.toLowerCase());
    if (!product) {
      errors.push(`Produk "${name}" tidak ada atau nonaktif di tim ini.`);
    } else if (owner && !lookup.held.get(owner.id)?.has(product.id)) {
      errors.push(`Produk ${product.name} belum dipegang ${owner.shortName}.`);
    } else {
      productIds.push(product.id);
      resolvedNames.push(product.name);
    }
  }

  const salesName = (raw.sales ?? "").trim();
  const divisionCode = (raw.sales_division ?? "").trim().toLowerCase();
  const division = divisionCode
    ? lookup.divisions.get(divisionCode)
    : undefined;
  if (divisionCode && !division) {
    errors.push(`Divisi sales "${raw.sales_division}" tidak dikenal.`);
  }
  let salesId: string | null = null;
  let salesDivisionId: string | null = division?.id ?? null;
  if (!salesName) {
    errors.push("Sales wajib diisi.");
  } else {
    const candidates = lookup.sales.get(normalizeName(salesName)) ?? [];
    const inDivision = division
      ? candidates.filter((s) => s.divisionId === division.id)
      : candidates;
    if (inDivision.length === 1 && inDivision[0]) {
      salesId = inDivision[0].id;
      salesDivisionId = inDivision[0].divisionId;
    } else if (inDivision.length > 1) {
      errors.push(
        `Sales "${salesName}" ada di beberapa divisi; isi Divisi sales.`,
      );
    } else if (division?.active) {
      notes.push(
        `Sales baru "${salesName}" akan dibuat di divisi ${raw.sales_division?.trim()}.`,
      );
    } else if (!division) {
      errors.push(
        `Sales "${salesName}" belum terdaftar; isi Divisi sales supaya dibuat otomatis.`,
      );
    } else {
      errors.push(`Divisi sales ${raw.sales_division} nonaktif.`);
    }
  }

  const dealValue = parseDealValue(raw.deal_value);
  if (dealValue === null) errors.push("Deal value harus angka positif.");
  const dealCurrency = parseCurrency(raw.deal_currency);
  if (dealCurrency === null) errors.push("Mata uang harus IDR atau USD.");

  const bantValues = {
    budget: parseBant(raw.bant_budget),
    authority: parseBant(raw.bant_authority),
    need: parseBant(raw.bant_need),
    timeline: parseBant(raw.bant_timeline),
  };
  for (const [key, value] of Object.entries(bantValues)) {
    if (value === null) errors.push(`BANT ${key} harus Ya atau Tidak.`);
  }

  const pocStart = parseDate(raw.poc_start);
  const pocEnd = parseDate(raw.poc_end);
  if (pocStart === undefined)
    errors.push("POC mulai bukan tanggal yang valid.");
  if (pocEnd === undefined)
    errors.push("POC selesai bukan tanggal yang valid.");
  if (pocStart && pocEnd && !isPocRangeValid(pocStart, pocEnd)) {
    errors.push("POC selesai lebih awal dari POC mulai.");
  }
  const pocResult = parsePocResult(raw.poc_result);
  if (pocResult === undefined)
    errors.push("Hasil POC harus Success atau Failed.");

  const { stages, unknown } = parseStages(raw.stages);
  if (unknown.length > 0) {
    errors.push(`Stage tidak dikenal: ${unknown.join(", ")}.`);
  }
  if (stages.includes("close_won") && stages.includes("close_lost")) {
    errors.push("Pilih salah satu: Close Won atau Close Lost.");
  }
  const funnelStatus = parseFunnelStatus(raw.funnel_status);
  if (funnelStatus === undefined) errors.push("Status funnel tidak dikenal.");

  const dealType = parseDealType(raw.deal_type);
  if (dealType === undefined) errors.push("Jenis deal harus New atau Renewal.");
  const targetClose = parseTargetClose(raw.target_close);
  if (targetClose === undefined) {
    errors.push(
      "Target close tidak terbaca. Contoh: 2026-12 atau DEC-Q4-FY26.",
    );
  }
  const distributor = (raw.distributor ?? "").trim();
  if (distributor.length > DISTRIBUTOR_MAX) {
    errors.push(`Distributor maksimal ${DISTRIBUTOR_MAX} karakter.`);
  }
  const dealReg = (raw.deal_reg ?? "").trim();
  if (dealReg.length > DEAL_REG_MAX) {
    errors.push(`Deal reg maksimal ${DEAL_REG_MAX} karakter.`);
  }

  const notesText = (raw.notes ?? "").trim();
  if (notesText.length > NOTES_MAX) {
    errors.push(`Catatan maksimal ${NOTES_MAX} karakter.`);
  }

  if (errors.length > 0 || !owner) return { row: null, errors, notes };
  return {
    row: {
      customerName,
      customerId,
      owner,
      productIds,
      productNames: resolvedNames,
      salesName,
      salesId,
      salesDivisionId,
      dealValue: dealValue ?? 0,
      dealCurrency: dealCurrency ?? "IDR",
      bant: {
        budget: bantValues.budget ?? 0,
        authority: bantValues.authority ?? 0,
        need: bantValues.need ?? 0,
        timeline: bantValues.timeline ?? 0,
      },
      pocStart: pocStart ?? null,
      pocEnd: pocEnd ?? null,
      pocResult: pocResult ?? null,
      stages,
      funnelStatus: funnelStatus ?? null,
      dealType: dealType ?? undefined,
      targetCloseMonth: targetClose ?? undefined,
      distributor: distributor || undefined,
      dealReg: dealReg || undefined,
      notes: notesText || null,
    },
    errors,
    notes,
  };
}

type Match = { id: string; customerName: string; ownerShortName: string };

/**
 * Project yang cocok di tim tujuan: customer sama, pemilik sama, dan minimal
 * satu produk sama (belum dihapus). Satu query untuk semua baris.
 */
async function findMatches(
  ctx: ServiceCtx,
  tenantId: string,
  resolved: (ResolvedRow | null)[],
): Promise<Map<string, Match[]>> {
  const rows = resolved.filter((r): r is ResolvedRow => r?.customerId != null);
  const customerIds = [...new Set(rows.map((r) => r.customerId as string))];
  const byKey = new Map<string, Match[]>();
  if (customerIds.length === 0) return byKey;
  for (const chunk of chunkRows(customerIds, 1)) {
    const found = await ctx.db
      .select({
        id: projects.id,
        customerId: projects.customerId,
        ownerId: projects.ownerId,
        customerName: customers.name,
        ownerShortName: personnel.shortName,
        productId: projectProducts.productId,
      })
      .from(projects)
      .innerJoin(customers, eq(customers.id, projects.customerId))
      .innerJoin(personnel, eq(personnel.id, projects.ownerId))
      .innerJoin(projectProducts, eq(projectProducts.projectId, projects.id))
      .where(
        and(
          eq(projects.tenantId, tenantId),
          isNull(projects.deletedAt),
          inArray(projects.customerId, chunk),
        ),
      );
    for (const row of found) {
      const key = `${row.customerId}|${row.ownerId}|${row.productId}`;
      const list = byKey.get(key) ?? [];
      if (!list.some((m) => m.id === row.id)) {
        list.push({
          id: row.id,
          customerName: row.customerName,
          ownerShortName: row.ownerShortName,
        });
      }
      byKey.set(key, list);
    }
  }
  return byKey;
}

function matchFor(
  matches: Map<string, Match[]>,
  row: ResolvedRow,
): Match | null {
  if (!row.customerId) return null;
  for (const productId of row.productIds) {
    const found = matches.get(`${row.customerId}|${row.owner.id}|${productId}`);
    if (found?.[0]) return found[0];
  }
  return null;
}

function summaryOf(row: ResolvedRow): NonNullable<ImportRowResult["summary"]> {
  return {
    customer: row.customerName,
    owner: row.owner.fullName,
    products: row.productNames,
    deal: formatDealValue(row.dealValue, row.dealCurrency),
    stages: row.stages.map((key) => stageOf(key).label),
    funnel_status: row.funnelStatus
      ? FUNNEL_STATUS_LABELS[row.funnelStatus]
      : null,
  };
}

/** `POST /api/projects/import/preview`: validasi tanpa menulis apa pun. */
export async function previewImport(
  ctx: ServiceCtx,
  input: ImportPreviewInput,
): Promise<ImportPreviewResponse> {
  const tenantId = resolveTenant(ctx, input.tenant_id);
  const lookup = await loadLookup(ctx, tenantId, input.rows);
  const resolutions = input.rows.map((raw) => resolveRow(ctx, lookup, raw));
  const matches = await findMatches(
    ctx,
    tenantId,
    resolutions.map((r) => r.row),
  );
  const rows: ImportRowResult[] = resolutions.map((resolution, index) => {
    if (!resolution.row) {
      // Baris error tidak diimpor, jadi catatan (mis. customer baru) tidak relevan.
      return {
        index,
        status: "error",
        errors: resolution.errors,
        notes: [],
        match: null,
        summary: null,
      };
    }
    const match = matchFor(matches, resolution.row);
    return {
      index,
      status: match ? "match" : "new",
      errors: [],
      notes: resolution.notes,
      match: match
        ? {
            id: match.id,
            customer_name: match.customerName,
            owner_short_name: match.ownerShortName,
          }
        : null,
      summary: summaryOf(resolution.row),
    };
  });
  return {
    rows,
    counts: {
      new: rows.filter((r) => r.status === "new").length,
      match: rows.filter((r) => r.status === "match").length,
      error: rows.filter((r) => r.status === "error").length,
    },
  };
}

function messageOf(error: unknown): string {
  if (error instanceof AppError) {
    const details = error.fields ? Object.values(error.fields).join(" ") : "";
    return details ? `${error.message}: ${details}` : error.message;
  }
  return "Terjadi kesalahan saat menyimpan baris ini.";
}

async function ensureCustomer(
  ctx: ServiceCtx,
  row: ResolvedRow,
): Promise<string> {
  if (row.customerId) return row.customerId;
  const { item } = await findOrCreateCustomer(ctx, { name: row.customerName });
  return item.id;
}

async function ensureSales(ctx: ServiceCtx, row: ResolvedRow): Promise<string> {
  if (row.salesId) return row.salesId;
  if (!row.salesDivisionId) {
    throw new AppError(
      "validation",
      "Divisi sales wajib diisi untuk sales baru.",
    );
  }
  const { item } = await findOrCreateSalesPerson(ctx, {
    name: row.salesName,
    division_id: row.salesDivisionId,
  });
  return item.id;
}

async function createFromRow(
  ctx: ServiceCtx,
  tenantId: string,
  row: ResolvedRow,
): Promise<string> {
  const input: ProjectCreateInput = {
    tenant_id: tenantId,
    customer_id: await ensureCustomer(ctx, row),
    owner_id: row.owner.id,
    product_ids: row.productIds,
    sales_person_id: await ensureSales(ctx, row),
    sales_division_id: row.salesDivisionId ?? undefined,
    deal_value: row.dealValue,
    deal_currency: row.dealCurrency,
    bant_budget: row.bant.budget,
    bant_authority: row.bant.authority,
    bant_need: row.bant.need,
    bant_timeline: row.bant.timeline,
    poc_start: row.pocStart,
    poc_end: row.pocEnd,
    poc_result: row.pocResult,
    notes: row.notes,
    deal_type: row.dealType ?? null,
    target_close_month: row.targetCloseMonth ?? null,
    distributor: row.distributor ?? null,
    deal_reg: row.dealReg ?? null,
    stage_keys: row.stages,
    funnel_status: row.funnelStatus ?? undefined,
    link: "new",
  };
  return (await createProject(ctx, input)).id;
}

/** Update hanya menambah stage dan produk; field lain mengikuti file. */
async function updateFromRow(
  ctx: ServiceCtx,
  projectId: string,
  row: ResolvedRow,
): Promise<void> {
  const current = await getProject(ctx, projectId);
  const stageKeys = [
    ...new Set([...current.stages.map((s) => s.stage), ...row.stages]),
  ];
  await updateProject(ctx, projectId, {
    product_ids: [...new Set([...current.product_ids, ...row.productIds])],
    deal_value: row.dealValue,
    deal_currency: row.dealCurrency,
    bant_budget: row.bant.budget,
    bant_authority: row.bant.authority,
    bant_need: row.bant.need,
    bant_timeline: row.bant.timeline,
    poc_start: row.pocStart,
    poc_end: row.pocEnd,
    poc_result: row.pocResult,
    notes: row.notes,
    deal_type: row.dealType,
    target_close_month: row.targetCloseMonth,
    distributor: row.distributor,
    deal_reg: row.dealReg,
    stage_keys: stageKeys,
    funnel_status: row.funnelStatus ?? undefined,
  });
}

/**
 * `POST /api/projects/import/commit`: satu potongan baris. Setiap baris
 * divalidasi ulang dan disimpan sendiri-sendiri; satu baris gagal tidak
 * membatalkan baris lain.
 */
export async function commitImport(
  ctx: ServiceCtx,
  input: ImportCommitInput,
): Promise<ImportCommitResponse> {
  const tenantId = resolveTenant(ctx, input.tenant_id);
  const lookup = await loadLookup(
    ctx,
    tenantId,
    input.rows.map((r) => r.row),
  );
  const resolutions = input.rows.map((item) =>
    resolveRow(ctx, lookup, item.row),
  );
  const matches = await findMatches(
    ctx,
    tenantId,
    resolutions.map((r) => r.row),
  );

  const results: ImportCommitResult[] = [];
  for (const [position, item] of input.rows.entries()) {
    const resolution = resolutions[position];
    const done = (
      status: ImportCommitResult["status"],
      projectId: string | null = null,
      message: string | null = null,
    ) => {
      results.push({
        index: item.index,
        status,
        project_id: projectId,
        message,
      });
    };
    if (item.action === "skip") {
      done("skipped");
      continue;
    }
    if (!resolution?.row) {
      done("error", null, resolution?.errors.join(" ") ?? "Baris tidak valid.");
      continue;
    }
    const match = matchFor(matches, resolution.row);
    try {
      if (item.action === "update") {
        if (!match) {
          done("error", null, "Project yang cocok tidak ditemukan lagi.");
          continue;
        }
        await updateFromRow(ctx, match.id, resolution.row);
        done("updated", match.id);
      } else {
        done("created", await createFromRow(ctx, tenantId, resolution.row));
      }
    } catch (error) {
      done("error", null, messageOf(error));
    }
  }
  return { results };
}
