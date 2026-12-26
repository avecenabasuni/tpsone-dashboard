// Service project (funnel).
//
// Aturan utama:
// - Staff membuat project atas namanya sendiri. Manager dan admin wajib memilih
//   pemilik dari personnel aktif ber-role `staff`.
// - Produk baru wajib aktif dan sedang dipegang pemilik. Produk lama yang
//   sudah dilepas boleh tetap ada saat update.
// - Ubah dan hapus lewat `canEditProject`. Hapus = soft delete.
// - Project, produk, dan audit ditulis dalam satu `db.batch()`.

import {
  and,
  asc,
  count,
  desc,
  eq,
  exists,
  gte,
  inArray,
  isNull,
  lte,
  or,
  type SQL,
  sql,
} from "drizzle-orm";
import type { BatchItem } from "drizzle-orm/batch";
import {
  agingCard,
  agingPoc,
  agingReferenceDate,
  daysSinceUpdate,
  isPocTooLong,
  isStale,
} from "../../shared/aging";
import { bantPocDecision, bantPriority, bantTotal } from "../../shared/bant";
import { addDays, type IsoDate, todayJakarta } from "../../shared/dates";
import { quarterMonthRange } from "../../shared/deal-fields";
import {
  type FunnelStatus,
  initialStatus,
  stageKeysForStatus,
} from "../../shared/funnel-status";
import { normalizeName } from "../../shared/normalize";
import {
  isPocRangeValid,
  LINK_REQUIRED,
  type LinkCandidatesQuery,
  POC_END_MESSAGE,
  type ProjectCreateInput,
  type ProjectLeaveInput,
  type ProjectListQuery,
  type ProjectUpdateInput,
} from "../../shared/schemas/project";
import type { ProjectBulkUpdateInput } from "../../shared/schemas/saved-views";
import { stageOf } from "../../shared/stages";
import type { TenantDivision } from "../../shared/tenant";
import type {
  BulkResultItem,
  PersonnelProduct,
  ProjectCreateResponse,
  ProjectDetailView,
  ProjectDivisionView,
  ProjectLinkCandidate,
  ProjectListResponse,
  ProjectStageView,
  ProjectView,
  SettingsView,
} from "../../shared/types";
import { chunkRows } from "../db/bulk";
import { type Db, schema } from "../db/client";
import { containsLike } from "../db/like";
import type { NewProject, Project } from "../db/schema";
import { AppError } from "../errors";
import {
  canAssignOwner,
  canCreateInTenant,
  canDeleteSharedProject,
  canEditProject,
  canEditSharedProject,
  canManageOthers,
  type ProjectDivisionAccess,
} from "../policy";
import { auditStatement } from "./audit";
import type { ServiceCtx } from "./context";
import { loadSettings } from "./settings";
import {
  closeStageKeysSql,
  stageSyncStatements,
  toStageConflict,
} from "./stage-rules";
import {
  assertActiveMember,
  assertTenantSelected,
  type NoTenantUpdate,
  ofTenant,
  projectVisible,
  resolveWriteTenant,
  roleIn,
} from "./tenant-scope";

const {
  customers,
  personnel,
  personnelProducts,
  products,
  projectDivisions,
  projectProducts,
  projects,
  projectStages,
  salesDivisions,
  salesPeople,
  tenants,
} = schema;

type Statements = [BatchItem<"sqlite">, ...BatchItem<"sqlite">[]];

const PRODUCTS_NOT_HELD =
  "Produk harus aktif dan sedang dipegang pemilik project.";

function invalid(field: string, message: string): AppError {
  return new AppError("validation", "Input tidak valid", { [field]: message });
}

/**
 * Tanggal bisnis Asia/Jakarta dari `created_at` (epoch ms UTC). Jakarta selalu
 * UTC+7 tanpa DST, jadi cukup menambah 7 jam.
 */
const createdDateExpr = sql<string>`date(${projects.createdAt} / 1000, 'unixepoch', '+7 hours')`;

/**
 * Tanggal yang dihitung untuk project: tanggal stage saja. Aktivitas TPS tidak
 * terhubung ke project sejak v1.1.0.
 */
const projectDateRowsSql = sql`SELECT ps.date AS date FROM project_stages ps WHERE ps.project_id = ${projects.id}`;

/** First Activity: tanggal stage paling awal, kosong jika belum ada stage. */
const firstActivityExpr = sql<
  string | null
>`(SELECT MIN(d.date) FROM (${projectDateRowsSql}) d)`;

/** Last Update: tanggal stage paling baru, fallback tanggal `created_at`. */
const lastUpdateExpr = sql<string>`COALESCE((SELECT MAX(d.date) FROM (${projectDateRowsSql}) d), ${createdDateExpr})`;

/**
 * Tanggal project tertutup: tanggal stage penutup (hanya satu per project,
 * migrasi 0007), atau tanggal Dropped. Aging berhenti di tanggal ini.
 */
const closedOnExpr = sql<
  string | null
>`COALESCE((SELECT MIN(ps.date) FROM project_stages ps WHERE ps.project_id = ${projects.id} AND ps.stage IN ('close_won', 'close_lost')), ${projects.droppedOn})`;

/** Project beserta nama customer, pemilik, sales, divisi, dan tanggal turunan. */
function selectProjects(db: Db) {
  return db
    .select({
      project: projects,
      customerName: customers.name,
      ownerFullName: personnel.fullName,
      ownerShortName: personnel.shortName,
      salesName: salesPeople.name,
      divisionCode: salesDivisions.code,
      createdDate: createdDateExpr,
      firstActivity: firstActivityExpr,
      lastUpdate: lastUpdateExpr,
      closedOn: closedOnExpr,
    })
    .from(projects)
    .innerJoin(customers, eq(customers.id, projects.customerId))
    .innerJoin(personnel, eq(personnel.id, projects.ownerId))
    .leftJoin(salesPeople, eq(salesPeople.id, projects.salesPersonId))
    .leftJoin(salesDivisions, eq(salesDivisions.id, projects.salesDivisionId));
}

type ProjectRow = Awaited<ReturnType<typeof selectProjects>>[number];
type ProjectProductRow = PersonnelProduct & { projectId: string };

/** Satu baris `project_divisions` beserta nama Tenant, divisi, dan owner. */
type DivisionRow = {
  projectId: string;
  tenantId: string;
  tenantName: string;
  division: TenantDivision;
  ownerId: string;
  ownerFullName: string;
  ownerShortName: string;
};

/**
 * Semua divisi yang ikut sekumpulan project (sudah dimuat lewat scope),
 * urut waktu bergabung. Tanpa N+1.
 */
async function loadDivisionRows(
  ctx: ServiceCtx,
  projectIds: string[],
): Promise<Map<string, DivisionRow[]>> {
  const grouped = new Map<string, DivisionRow[]>(
    projectIds.map((id) => [id, []]),
  );
  for (const chunk of chunkRows(projectIds, 1)) {
    const rows = await ctx.db
      .select({
        projectId: projectDivisions.projectId,
        tenantId: projectDivisions.tenantId,
        tenantName: tenants.name,
        division: tenants.division,
        ownerId: projectDivisions.ownerId,
        ownerFullName: personnel.fullName,
        ownerShortName: personnel.shortName,
      })
      .from(projectDivisions)
      .innerJoin(tenants, eq(tenants.id, projectDivisions.tenantId))
      .innerJoin(personnel, eq(personnel.id, projectDivisions.ownerId))
      .where(inArray(projectDivisions.projectId, chunk))
      .orderBy(asc(projectDivisions.joinedAt), asc(projectDivisions.tenantId));
    for (const row of rows) {
      grouped.get(row.projectId)?.push(row);
    }
  }
  return grouped;
}

function divisionAccess(
  ctx: ServiceCtx,
  rows: DivisionRow[],
): ProjectDivisionAccess[] {
  return rows.map((row) => ({
    role: roleIn(ctx, row.tenantId),
    ownerId: row.ownerId,
  }));
}

/** Actor boleh mewakili divisi ini: owner divisi, atasannya, atau admin. */
function canActForDivision(
  ctx: ServiceCtx,
  row: { tenantId: string; ownerId: string },
): boolean {
  return canEditProject(ctx.actor, roleIn(ctx, row.tenantId), ctx.org, row);
}

/**
 * Peran actor dan owner setiap divisi untuk sekumpulan project (sudah dimuat
 * lewat scope), untuk `canEditSharedProject`. Tanpa N+1.
 */
export async function loadDivisionAccess(
  ctx: ServiceCtx,
  projectIds: string[],
): Promise<Map<string, ProjectDivisionAccess[]>> {
  const rows = await loadDivisionRows(ctx, projectIds);
  return new Map(
    [...rows].map(([id, list]) => [id, divisionAccess(ctx, list)]),
  );
}

/** `canEditSharedProject` untuk satu project yang sudah dimuat lewat scope. */
export async function canEditLoadedProject(
  ctx: ServiceCtx,
  projectId: string,
): Promise<boolean> {
  const divisions = await loadDivisionAccess(ctx, [projectId]);
  return canEditSharedProject(
    ctx.actor,
    ctx.org,
    divisions.get(projectId) ?? [],
  );
}

/** Produk untuk sekumpulan project. Satu query, tanpa N+1. */
async function selectProjectProducts(
  ctx: ServiceCtx,
  projectIds: string[],
): Promise<Map<string, PersonnelProduct[]>> {
  const grouped = new Map<string, PersonnelProduct[]>();
  // Satu parameter per id. Ukuran halaman maksimal 100, jadi tetap dipecah
  // supaya aman dari batas 100 bound parameter D1.
  for (const chunk of chunkRows(projectIds, 1)) {
    const rows: ProjectProductRow[] = await ctx.db
      .select({
        projectId: projectProducts.projectId,
        id: products.id,
        name: products.name,
        color: products.color,
        active: products.active,
      })
      .from(projectProducts)
      .innerJoin(products, eq(products.id, projectProducts.productId))
      .where(
        // `chunk` berisi project yang sudah dimuat lewat `projectVisible`.
        // Link produk tidak difilter tenant_id: link project bersama dicap
        // divisi asal yang belum tentu ada di Pilihan_Tenant.
        inArray(projectProducts.projectId, chunk),
      )
      .orderBy(asc(products.name));
    for (const { projectId, ...product } of rows) {
      const bucket = grouped.get(projectId);
      if (bucket) {
        bucket.push(product);
      } else {
        grouped.set(projectId, [product]);
      }
    }
  }
  return grouped;
}

/** Konteks aging satu request: hari ini dan ambang dari `app_settings`. */
type AgingContext = { today: IsoDate; thresholds: SettingsView };

async function loadAgingContext(ctx: ServiceCtx): Promise<AgingContext> {
  return {
    today: todayJakarta(ctx.now),
    thresholds: await loadSettings(ctx.db),
  };
}

function toView(
  row: ProjectRow,
  productList: PersonnelProduct[],
  divisionRows: DivisionRow[],
  ctx: ServiceCtx,
  aging: AgingContext,
): ProjectView {
  const p = row.project;
  const divisions = divisionAccess(ctx, divisionRows);
  const divisionViews: ProjectDivisionView[] = divisionRows.map((division) => {
    const isOrigin = division.tenantId === p.tenantId;
    return {
      tenant: { id: division.tenantId, name: division.tenantName },
      division: division.division,
      owner: {
        id: division.ownerId,
        full_name: division.ownerFullName,
        short_name: division.ownerShortName,
      },
      is_origin: isOrigin,
      // Salinan ditulis di tim itu, jadi tim itu harus ada di Pilihan_Tenant.
      can_leave:
        !isOrigin &&
        !p.isClosed &&
        ctx.tenants.selected.includes(division.tenantId) &&
        canActForDivision(ctx, division),
    };
  });
  // Project closed dibekukan di tanggal close (lihat `agingReferenceDate`).
  const referenceDate = agingReferenceDate(row.closedOn, aging.today);
  const daysSince = daysSinceUpdate(row.lastUpdate, referenceDate);
  const pocAging = agingPoc(p.pocStart, p.pocEnd, referenceDate);
  const totalBant = bantTotal({
    bant_budget: p.bantBudget,
    bant_authority: p.bantAuthority,
    bant_need: p.bantNeed,
    bant_timeline: p.bantTimeline,
  });
  return {
    id: p.id,
    tenant: {
      id: p.tenantId,
      name: ctx.tenants.access.find((t) => t.id === p.tenantId)?.name ?? "",
    },
    project_name: p.projectName,
    customer: { id: p.customerId, name: row.customerName },
    owner: {
      id: p.ownerId,
      full_name: row.ownerFullName,
      short_name: row.ownerShortName,
    },
    sales_person:
      p.salesPersonId && row.salesName !== null
        ? { id: p.salesPersonId, name: row.salesName }
        : null,
    sales_division:
      p.salesDivisionId && row.divisionCode !== null
        ? { id: p.salesDivisionId, code: row.divisionCode }
        : null,
    products: productList,
    product_ids: productList.map((product) => product.id),
    is_bundle: productList.length >= 2,
    deal_value: p.dealValue,
    deal_currency: p.dealCurrency,
    bant_budget: p.bantBudget,
    bant_authority: p.bantAuthority,
    bant_need: p.bantNeed,
    bant_timeline: p.bantTimeline,
    bant_total: totalBant,
    priority: bantPriority(totalBant),
    poc_decision: bantPocDecision(totalBant),
    poc_start: p.pocStart,
    poc_end: p.pocEnd,
    poc_result: p.pocResult,
    notes: p.notes,
    current_stage: p.currentStage,
    is_closed: p.isClosed,
    funnel_status: p.funnelStatus,
    deal_type: p.dealType,
    target_close_month: p.targetCloseMonth,
    distributor: p.distributor,
    deal_reg: p.dealReg,
    divisions: divisionViews,
    first_activity: row.firstActivity,
    last_update: row.lastUpdate,
    days_since_update: daysSince,
    closed_on: row.closedOn,
    aging_card: agingCard(row.firstActivity, row.createdDate, referenceDate),
    aging_poc: pocAging,
    is_stale: isStale(
      { isClosed: p.isClosed, daysSinceUpdate: daysSince },
      aging.thresholds.stale_days,
    ),
    is_poc_too_long: isPocTooLong(
      {
        currentStage: p.currentStage,
        isClosed: p.isClosed,
        agingPoc: pocAging,
      },
      aging.thresholds.poc_warn_days,
    ),
    can_edit: canEditSharedProject(ctx.actor, ctx.org, divisions),
    can_delete: divisionRows.some(
      (division) =>
        division.tenantId === p.tenantId &&
        canDeleteSharedProject(ctx.actor, ctx.org, {
          role: roleIn(ctx, division.tenantId),
          ownerId: division.ownerId,
        }),
    ),
    created_at: p.createdAt,
    updated_at: p.updatedAt,
  };
}

/**
 * Project yang belum dihapus dan ada di Pilihan_Tenant. Project terhapus, atau
 * milik Tenant di luar pilihan, dibalas 404 (Req 3.3).
 */
export async function loadActiveProject(
  ctx: ServiceCtx,
  id: string,
): Promise<Project> {
  const row = await ctx.db.query.projects.findFirst({
    where: and(
      eq(projects.id, id),
      isNull(projects.deletedAt),
      projectVisible(ctx, projects.id),
    ),
  });
  if (!row) {
    throw new AppError("not_found", "Project tidak ditemukan.");
  }
  return row;
}

/**
 * Riwayat stage sebuah project, tanggal terbaru di atas. Untuk tanggal yang
 * sama, `order` stage yang lebih tinggi di atas (sesuai derivasi stage).
 */
export async function loadProjectStages(
  db: Db,
  projectId: string,
): Promise<ProjectStageView[]> {
  const rows = await db
    .select({
      id: projectStages.id,
      stage: projectStages.stage,
      date: projectStages.date,
    })
    .from(projectStages)
    .where(eq(projectStages.projectId, projectId));
  return rows.sort(
    (a, b) =>
      b.date.localeCompare(a.date) ||
      stageOf(b.stage).order - stageOf(a.stage).order,
  );
}

/** Detail project: ringkasan, produk, dan riwayat stage. */
export async function getProject(
  ctx: ServiceCtx,
  id: string,
): Promise<ProjectDetailView> {
  const [row] = await selectProjects(ctx.db)
    .where(
      and(
        eq(projects.id, id),
        isNull(projects.deletedAt),
        projectVisible(ctx, projects.id),
      ),
    )
    .limit(1);
  if (!row) {
    throw new AppError("not_found", "Project tidak ditemukan.");
  }
  const productMap = await selectProjectProducts(ctx, [id]);
  const divisionMap = await loadDivisionRows(ctx, [id]);
  const aging = await loadAgingContext(ctx);
  return {
    ...toView(
      row,
      productMap.get(id) ?? [],
      divisionMap.get(id) ?? [],
      ctx,
      aging,
    ),
    stages: await loadProjectStages(ctx.db, id),
  };
}

function orderFor(sort: ProjectListQuery["sort"]): SQL[] {
  switch (sort) {
    case "stale_desc":
      // Project open dulu, lalu Last Update paling lama.
      return [asc(projects.isClosed), asc(lastUpdateExpr), desc(projects.id)];
    case "created_desc":
      return [desc(projects.createdAt), desc(projects.id)];
    case "customer_asc":
      return [asc(customers.name), desc(projects.updatedAt)];
    case "deal_value_idr_desc":
      return [
        desc(sql`${projects.dealCurrency} = 'IDR'`),
        desc(projects.dealValue),
        desc(projects.updatedAt),
      ];
    case "deal_value_usd_desc":
      return [
        desc(sql`${projects.dealCurrency} = 'USD'`),
        desc(projects.dealValue),
        desc(projects.updatedAt),
      ];
    default:
      return [desc(projects.updatedAt), desc(projects.id)];
  }
}

/**
 * Filter status. `needs_update` = project open dengan Days Since Update di
 * atas `stale_days`, setara `last_update < hari ini - stale_days`.
 */
function statusCondition(
  status: ProjectListQuery["status"],
  aging: AgingContext,
): SQL | undefined {
  switch (status) {
    case "open":
      return eq(projects.isClosed, false);
    case "closed":
      return eq(projects.isClosed, true);
    case "needs_update": {
      const cutoff = addDays(aging.today, -aging.thresholds.stale_days);
      return and(
        eq(projects.isClosed, false),
        sql`${lastUpdateExpr} < ${cutoff}`,
      );
    }
    default:
      return undefined;
  }
}

/** Target close di dalam satu kuartal (`YYYY-Qn`). */
function targetQuarterCondition(quarter: string | undefined) {
  if (!quarter) return undefined;
  const range = quarterMonthRange(quarter);
  if (!range) return undefined;
  return and(
    gte(projects.targetCloseMonth, range.from),
    lte(projects.targetCloseMonth, range.to),
  );
}

/** Daftar project dengan filter, sort, dan pagination server-side. */
export async function listProjects(
  ctx: ServiceCtx,
  query: ProjectListQuery,
): Promise<ProjectListResponse> {
  const aging = await loadAgingContext(ctx);
  const term = query.q ? normalizeName(query.q) : "";
  const where = and(
    isNull(projects.deletedAt),
    projectVisible(ctx, projects.id),
    query.tps ? eq(projects.ownerId, query.tps) : undefined,
    query.division ? eq(projects.salesDivisionId, query.division) : undefined,
    statusCondition(query.status, aging),
    query.stage ? eq(projects.currentStage, query.stage) : undefined,
    query.funnel_status
      ? eq(projects.funnelStatus, query.funnel_status)
      : undefined,
    query.deal_type ? eq(projects.dealType, query.deal_type) : undefined,
    targetQuarterCondition(query.target_quarter),
    query.shared
      ? sql`(SELECT COUNT(*) FROM ${projectDivisions} pd WHERE pd.project_id = ${projects.id}) > 1`
      : undefined,
    query.product
      ? exists(
          ctx.db
            .select({ one: sql`1` })
            .from(projectProducts)
            .where(
              and(
                eq(projectProducts.projectId, projects.id),
                eq(projectProducts.productId, query.product),
              ),
            ),
        )
      : undefined,
    term && query.q
      ? or(
          containsLike(customers.normalizedName, term),
          containsLike(projects.projectName, query.q.trim()),
        )
      : undefined,
  );

  const [totalRow] = await ctx.db
    .select({ value: count() })
    .from(projects)
    .innerJoin(customers, eq(customers.id, projects.customerId))
    .where(where);
  const total = totalRow?.value ?? 0;

  const rows = await selectProjects(ctx.db)
    .where(where)
    .orderBy(...orderFor(query.sort))
    .limit(query.page_size)
    .offset((query.page - 1) * query.page_size);
  const productMap = await selectProjectProducts(
    ctx,
    rows.map((row) => row.project.id),
  );
  const divisionMap = await loadDivisionRows(
    ctx,
    rows.map((row) => row.project.id),
  );

  return {
    items: rows.map((row) =>
      toView(
        row,
        productMap.get(row.project.id) ?? [],
        divisionMap.get(row.project.id) ?? [],
        ctx,
        aging,
      ),
    ),
    total,
    page: query.page,
    page_size: query.page_size,
  };
}

async function assertCustomerExists(db: Db, customerId: string) {
  const row = await db.query.customers.findFirst({
    where: eq(customers.id, customerId),
  });
  if (!row) {
    throw invalid("customer_id", "Customer tidak ditemukan.");
  }
}

async function loadSalesDivisionId(
  db: Db,
  salesPersonId: string,
): Promise<string> {
  const row = await db.query.salesPeople.findFirst({
    where: eq(salesPeople.id, salesPersonId),
  });
  if (!row) {
    throw invalid("sales_person_id", "Sales tidak ditemukan.");
  }
  return row.divisionId;
}

async function assertDivisionExists(db: Db, divisionId: string) {
  const row = await db.query.salesDivisions.findFirst({
    where: eq(salesDivisions.id, divisionId),
  });
  if (!row) {
    throw invalid("sales_division_id", "Divisi tidak ditemukan.");
  }
}

/**
 * Semua produk wajib aktif, milik Tenant project, dan sedang dipegang `ownerId`
 * di Tenant itu (Req 3.6, 6.6).
 */
async function assertProductsHeldByOwner(
  db: Db,
  tenantId: string,
  ownerId: string,
  productIds: string[],
): Promise<void> {
  if (productIds.length === 0) {
    return;
  }
  const held = await db
    .select({ id: products.id })
    .from(personnelProducts)
    .innerJoin(products, eq(products.id, personnelProducts.productId))
    .where(
      and(
        eq(personnelProducts.personnelId, ownerId),
        ofTenant(personnelProducts.tenantId, tenantId),
        ofTenant(products.tenantId, tenantId),
        eq(products.active, true),
        inArray(products.id, productIds),
      ),
    );
  if (held.length !== productIds.length) {
    throw invalid("product_ids", PRODUCTS_NOT_HELD);
  }
}

/** Insert relasi produk, dipecah supaya tiap query di bawah 100 parameter. */
function insertProductLinks(
  db: Db,
  projectId: string,
  tenantId: string,
  productIds: string[],
) {
  const rows = productIds.map((productId) => ({
    projectId,
    productId,
    tenantId,
  }));
  return chunkRows(rows, 3).map((chunk) =>
    db.insert(projectProducts).values(chunk),
  );
}

/**
 * Statement status funnel manual, dijalankan setelah statement stage di batch
 * yang sama supaya menang dari status turunan stage. Dropped menutup deal
 * tanpa stage penutup; status lain tertutup hanya jika ada stage penutup.
 */
function funnelStatusStatement(
  ctx: ServiceCtx,
  projectId: string,
  tenantId: string,
  status: FunnelStatus,
) {
  return ctx.db
    .update(projects)
    .set({
      funnelStatus: status,
      // Tanggal drop dipertahankan bila status sudah Dropped sebelumnya.
      droppedOn:
        status === "dropped"
          ? sql`COALESCE(${projects.droppedOn}, ${todayJakarta(ctx.now)})`
          : null,
      isClosed:
        status === "dropped"
          ? true
          : sql`EXISTS (SELECT 1 FROM project_stages ps WHERE ps.project_id = ${projectId} AND ps.stage IN (${closeStageKeysSql}))`,
      updatedAt: ctx.now,
    })
    .where(
      and(eq(projects.id, projectId), ofTenant(projects.tenantId, tenantId)),
    );
}

/**
 * Daftar nilai untuk `IN (...)`, satu parameter per nilai. Hanya untuk daftar
 * pendek (nama produk satu project, maksimal `MAX_PROJECT_PRODUCTS`).
 */
function sqlList(values: readonly string[]): SQL {
  return sql.join(
    values.map((value) => sql`${value}`),
    sql`, `,
  );
}

/** Divisi (TPS/PS) sebuah Tenant. */
async function divisionOfTenant(
  db: Db,
  tenantId: string,
): Promise<TenantDivision> {
  const row = await db.query.tenants.findFirst({
    where: eq(tenants.id, tenantId),
    columns: { division: true },
  });
  return row?.division ?? "tps";
}

/**
 * Deal terbuka di divisi lain yang cocok untuk project baru di `tenantId`:
 * customer sama, minimal satu nama produk sama (tanpa beda huruf besar/kecil), dan belum
 * diikuti divisi yang sama. Sengaja melintasi Pilihan_Tenant (pencarian
 * pasangan lintas divisi); yang dikembalikan hanya ringkasan seperlunya.
 */
async function findLinkCandidates(
  ctx: ServiceCtx,
  tenantId: string,
  customerId: string,
  productIds: string[],
  /** Validasi satu kandidat pilihan pengguna (tanpa batas jumlah daftar). */
  onlyId?: string,
): Promise<ProjectLinkCandidate[]> {
  const names = (
    await ctx.db
      .select({ name: sql<string>`lower(${products.name})` })
      .from(products)
      .where(
        and(
          inArray(products.id, productIds),
          ofTenant(products.tenantId, tenantId),
        ),
      )
  ).map((row) => row.name);
  if (names.length === 0) return [];
  const division = await divisionOfTenant(ctx.db, tenantId);
  const nameList = sqlList(names);
  const rows = await ctx.db
    .select({
      id: projects.id,
      projectName: projects.projectName,
      tenantId: projects.tenantId,
      tenantName: tenants.name,
      division: tenants.division,
      ownerShortName: personnel.shortName,
      funnelStatus: projects.funnelStatus,
      createdAt: projects.createdAt,
    })
    .from(projects)
    .innerJoin(tenants, eq(tenants.id, projects.tenantId))
    .innerJoin(personnel, eq(personnel.id, projects.ownerId))
    .where(
      and(
        eq(projects.customerId, customerId),
        onlyId === undefined ? undefined : eq(projects.id, onlyId),
        isNull(projects.deletedAt),
        eq(projects.isClosed, false),
        eq(tenants.status, "active"),
        sql`NOT EXISTS (SELECT 1 FROM project_divisions pd JOIN tenants t ON t.id = pd.tenant_id WHERE pd.project_id = ${projects.id} AND t.division = ${division})`,
        sql`EXISTS (SELECT 1 FROM project_products pp JOIN products pr ON pr.id = pp.product_id WHERE pp.project_id = ${projects.id} AND lower(pr.name) IN (${nameList}))`,
      ),
    )
    .orderBy(desc(projects.updatedAt), asc(projects.id))
    .limit(10);
  if (rows.length === 0) return [];
  const matched = await ctx.db
    .select({ projectId: projectProducts.projectId, name: products.name })
    .from(projectProducts)
    .innerJoin(products, eq(products.id, projectProducts.productId))
    .where(
      and(
        inArray(
          projectProducts.projectId,
          rows.map((row) => row.id),
        ),
        sql`lower(${products.name}) IN (${nameList})`,
      ),
    )
    .orderBy(asc(products.name));
  return rows.map((row) => ({
    id: row.id,
    project_name: row.projectName,
    tenant: { id: row.tenantId, name: row.tenantName },
    division: row.division,
    owner_short_name: row.ownerShortName,
    funnel_status: row.funnelStatus,
    products: matched
      .filter((item) => item.projectId === row.id)
      .map((item) => item.name),
    created_at: row.createdAt,
  }));
}

/** Pemilik project baru: actor sendiri, atau pilihan (diri/bawahan) bila punya bawahan. */
async function resolveNewOwner(
  ctx: ServiceCtx,
  tenantId: string,
  ownerInput: string | undefined,
): Promise<string> {
  const role = roleIn(ctx, tenantId);
  let ownerId = ctx.actor.personnelId;
  if (canManageOthers(ctx.actor, ctx.org)) {
    if (!ownerInput) {
      throw invalid("owner_id", "Pemilik project wajib dipilih.");
    }
    if (!canAssignOwner(ctx.actor, role, ctx.org, ownerInput)) {
      throw invalid(
        "owner_id",
        "Pemilik harus Anda sendiri atau bawahan Anda.",
      );
    }
    ownerId = ownerInput;
  }
  await assertActiveMember(ctx, tenantId, ownerId, {
    field: "owner_id",
    staffOnly: true,
  });
  return ownerId;
}

/** Tenant tulis untuk project baru yang boleh ditambah actor. */
function resolveCreateTenant(ctx: ServiceCtx, input?: string): string {
  const tenantId = resolveWriteTenant(ctx, input);
  if (!canCreateInTenant(ctx.actor, roleIn(ctx, tenantId))) {
    throw new AppError(
      "forbidden",
      "Anda tidak dapat menambah project di tim ini.",
    );
  }
  return tenantId;
}

/** `GET /api/projects/link-candidates`: deal di divisi lain yang bisa digabung. */
export async function listLinkCandidates(
  ctx: ServiceCtx,
  query: LinkCandidatesQuery,
): Promise<ProjectLinkCandidate[]> {
  const tenantId = resolveCreateTenant(ctx, query.tenant_id);
  return findLinkCandidates(
    ctx,
    tenantId,
    query.customer_id,
    query.product_ids,
  );
}

/** Jumlah baris yang diubah statement mentah di hasil `db.batch`. */
function changesOf(result: unknown): number {
  return (result as { meta?: { changes?: number } }).meta?.changes ?? 0;
}

/**
 * Gabungkan divisi `tenantId` ke deal `projectId` dengan owner `ownerId`.
 * Insert bersyarat di batch yang sama: deal masih open, belum dihapus, dan
 * belum diikuti divisi yang sama (dua join bersamaan tidak bisa sama-sama
 * masuk). Audit di divisi yang bergabung dan divisi asal mencatat `applied`.
 */
async function joinProject(
  ctx: ServiceCtx,
  projectId: string,
  tenantId: string,
  ownerId: string,
): Promise<ProjectCreateResponse> {
  const target = await ctx.db.query.projects.findFirst({
    where: eq(projects.id, projectId),
    columns: { tenantId: true },
  });
  if (!target) {
    throw new AppError("not_found", "Project tidak ditemukan.");
  }
  const division = await divisionOfTenant(ctx.db, tenantId);
  const changes = {
    division_joined: { tenant_id: tenantId, owner_id: ownerId },
  };
  const applied = {
    applied: sql`EXISTS (SELECT 1 FROM project_divisions WHERE project_id = ${projectId} AND tenant_id = ${tenantId} AND joined_at = ${ctx.now} AND joined_by = ${ctx.actor.personnelId})`,
  };
  const [inserted] = await ctx.db.batch([
    // insert...select memakai semua kolom tabel sesuai urutan definisinya.
    ctx.db.insert(projectDivisions).select(
      sql`SELECT ${projectId}, ${tenantId}, ${ownerId}, ${ctx.now}, ${ctx.actor.personnelId}
        WHERE EXISTS (SELECT 1 FROM projects p WHERE p.id = ${projectId} AND p.deleted_at IS NULL AND p.is_closed = 0)
          AND NOT EXISTS (SELECT 1 FROM project_divisions pd JOIN tenants t ON t.id = pd.tenant_id WHERE pd.project_id = ${projectId} AND t.division = ${division})`,
    ),
    auditStatement(
      ctx,
      tenantId,
      "project",
      projectId,
      "update",
      changes,
      applied,
    ),
    auditStatement(
      ctx,
      target.tenantId,
      "project",
      projectId,
      "update",
      changes,
      applied,
    ),
  ]);
  if (changesOf(inserted) === 0) {
    throw new AppError(
      "conflict",
      "Deal ini baru saja berubah (sudah ditutup, dihapus, atau diikuti tim lain). Muat ulang lalu coba lagi.",
    );
  }
  return { ...(await getProject(ctx, projectId)), joined: true };
}

export async function createProject(
  ctx: ServiceCtx,
  input: ProjectCreateInput,
): Promise<ProjectCreateResponse> {
  const tenantId = resolveCreateTenant(ctx, input.tenant_id);
  // Tanpa bawahan: pemilik selalu dirinya, apa pun nilai yang dikirim client.
  const ownerId = await resolveNewOwner(ctx, tenantId, input.owner_id);
  await assertCustomerExists(ctx.db, input.customer_id);
  await assertProductsHeldByOwner(ctx.db, tenantId, ownerId, input.product_ids);

  // Deal yang sama di divisi lain: gabung (satu kandidat atau pilihan
  // pengguna), minta pilihan (lebih dari satu), atau buat baru.
  if (input.link === "auto") {
    const candidates = await findLinkCandidates(
      ctx,
      tenantId,
      input.customer_id,
      input.product_ids,
    );
    if (candidates.length > 1) {
      throw new AppError(
        "conflict",
        "Ada beberapa deal yang cocok di divisi lain. Pilih deal yang mau digabung, atau buat deal terpisah.",
        { link: LINK_REQUIRED },
      );
    }
    const [only] = candidates;
    if (only) return joinProject(ctx, only.id, tenantId, ownerId);
  } else if (input.link !== "new") {
    const chosen = await findLinkCandidates(
      ctx,
      tenantId,
      input.customer_id,
      input.product_ids,
      input.link,
    );
    if (chosen.length === 0) {
      throw invalid(
        "link",
        "Deal yang dipilih tidak bisa digabung lagi. Muat ulang lalu pilih lagi.",
      );
    }
    return joinProject(ctx, input.link, tenantId, ownerId);
  }

  const stageKeys = input.funnel_status
    ? stageKeysForStatus(input.stage_keys, input.funnel_status)
    : input.stage_keys;
  const funnelStatus = input.funnel_status ?? initialStatus(stageKeys);

  const salesPersonId = input.sales_person_id;
  if (!salesPersonId) {
    throw invalid("sales_person_id", "Sales wajib dipilih.");
  }
  let salesDivisionId: string | null = await loadSalesDivisionId(
    ctx.db,
    salesPersonId,
  );
  if (input.sales_division_id !== undefined) {
    salesDivisionId = input.sales_division_id;
    if (salesDivisionId) {
      await assertDivisionExists(ctx.db, salesDivisionId);
    }
  }

  const id = crypto.randomUUID();
  const row: NewProject = {
    id,
    projectName: input.project_name ?? null,
    customerId: input.customer_id,
    ownerId,
    salesPersonId,
    salesDivisionId,
    dealValue: input.deal_value,
    dealCurrency: input.deal_currency,
    bantBudget: input.bant_budget,
    bantAuthority: input.bant_authority,
    bantNeed: input.bant_need,
    bantTimeline: input.bant_timeline,
    pocStart: input.poc_start ?? null,
    pocEnd: input.poc_end ?? null,
    pocResult: input.poc_result ?? null,
    notes: input.notes ?? null,
    currentStage: null,
    isClosed: funnelStatus === "dropped",
    funnelStatus,
    createdBy: ctx.actor.personnelId,
    createdAt: ctx.now,
    updatedAt: ctx.now,
    deletedAt: null,
    tenantId,
    droppedOn: funnelStatus === "dropped" ? todayJakarta(ctx.now) : null,
    dealType: input.deal_type ?? null,
    targetCloseMonth: input.target_close_month ?? null,
    distributor: input.distributor ?? null,
    dealReg: input.deal_reg ?? null,
  };

  const createStatements: Statements = [
    ctx.db.insert(projects).values(row),
    ...insertProductLinks(ctx.db, id, tenantId, input.product_ids),
    ...stageSyncStatements(ctx, id, tenantId, [], stageKeys),
    auditStatement(ctx, tenantId, "project", id, "create", {
      after: {
        project_name: row.projectName,
        customer_id: row.customerId,
        owner_id: row.ownerId,
        sales_person_id: row.salesPersonId,
        sales_division_id: row.salesDivisionId,
        deal_value: row.dealValue,
        deal_currency: row.dealCurrency,
        bant_budget: row.bantBudget,
        bant_authority: row.bantAuthority,
        bant_need: row.bantNeed,
        bant_timeline: row.bantTimeline,
        poc_start: row.pocStart,
        poc_end: row.pocEnd,
        poc_result: row.pocResult,
        notes: row.notes,
        deal_type: row.dealType,
        target_close_month: row.targetCloseMonth,
        distributor: row.distributor,
        deal_reg: row.dealReg,
        funnel_status: funnelStatus,
        product_ids: input.product_ids,
      },
    }),
  ];
  if (input.funnel_status) {
    createStatements.push(
      funnelStatusStatement(ctx, id, tenantId, input.funnel_status),
    );
  }
  try {
    await ctx.db.batch(createStatements);
  } catch (error) {
    throw toStageConflict(error);
  }
  return { ...(await getProject(ctx, id)), joined: false };
}

/** Kolom yang bisa diubah lewat PATCH (selain produk). */
const UPDATABLE = {
  project_name: "projectName",
  customer_id: "customerId",
  owner_id: "ownerId",
  sales_person_id: "salesPersonId",
  sales_division_id: "salesDivisionId",
  deal_value: "dealValue",
  deal_currency: "dealCurrency",
  bant_budget: "bantBudget",
  bant_authority: "bantAuthority",
  bant_need: "bantNeed",
  bant_timeline: "bantTimeline",
  poc_start: "pocStart",
  poc_end: "pocEnd",
  poc_result: "pocResult",
  notes: "notes",
  deal_type: "dealType",
  target_close_month: "targetCloseMonth",
  distributor: "distributor",
  deal_reg: "dealReg",
} as const satisfies Record<string, keyof NewProject>;

export async function updateProject(
  ctx: ServiceCtx,
  id: string,
  patch: ProjectUpdateInput,
): Promise<ProjectView> {
  const current = await loadActiveProject(ctx, id);
  const role = roleIn(ctx, current.tenantId);
  if (!(await canEditLoadedProject(ctx, id))) {
    throw new AppError(
      "forbidden",
      "Anda hanya dapat mengubah project milik sendiri.",
    );
  }

  // Tenant project tidak pernah berubah setelah insert (Req 7.7).
  const next: NoTenantUpdate<Partial<NewProject>> = {};

  if (patch.owner_id !== undefined && patch.owner_id !== current.ownerId) {
    if (!canAssignOwner(ctx.actor, role, ctx.org, patch.owner_id)) {
      throw new AppError(
        "forbidden",
        "Pemilik baru harus Anda sendiri atau bawahan Anda.",
      );
    }
    await assertActiveMember(ctx, current.tenantId, patch.owner_id, {
      field: "owner_id",
      staffOnly: true,
    });
    next.ownerId = patch.owner_id;
  }
  const ownerId = next.ownerId ?? current.ownerId;

  if (
    patch.customer_id !== undefined &&
    patch.customer_id !== current.customerId
  ) {
    await assertCustomerExists(ctx.db, patch.customer_id);
    next.customerId = patch.customer_id;
  }

  if (
    patch.sales_person_id !== undefined &&
    patch.sales_person_id !== current.salesPersonId
  ) {
    next.salesPersonId = patch.sales_person_id;
    // Sales baru mengisi divisi project, kecuali divisi ikut dikirim.
    const divisionId = await loadSalesDivisionId(ctx.db, patch.sales_person_id);
    if (patch.sales_division_id === undefined) {
      next.salesDivisionId = divisionId;
    }
  }
  if (
    patch.sales_division_id !== undefined &&
    patch.sales_division_id !== current.salesDivisionId
  ) {
    if (patch.sales_division_id) {
      await assertDivisionExists(ctx.db, patch.sales_division_id);
    }
    next.salesDivisionId = patch.sales_division_id;
  }

  // POC: jika hanya satu sisi yang dikirim, bandingkan dengan nilai tersimpan.
  const pocStart =
    patch.poc_start !== undefined ? patch.poc_start : current.pocStart;
  const pocEnd = patch.poc_end !== undefined ? patch.poc_end : current.pocEnd;
  if (!isPocRangeValid(pocStart, pocEnd)) {
    throw invalid("poc_end", POC_END_MESSAGE);
  }

  const simple = [
    "deal_value",
    "deal_currency",
    "bant_budget",
    "bant_authority",
    "bant_need",
    "bant_timeline",
    "poc_start",
    "poc_end",
    "poc_result",
    "project_name",
    "notes",
    "deal_type",
    "target_close_month",
    "distributor",
    "deal_reg",
  ] as const;
  for (const field of simple) {
    const value = patch[field];
    const column = UPDATABLE[field];
    if (value !== undefined && value !== current[column]) {
      (next as Record<string, unknown>)[column] = value;
    }
  }

  // Produk: yang sudah ada boleh dipertahankan walaupun sudah dilepas atau
  // nonaktif. Produk baru wajib aktif dan dipegang pemilik.
  let added: string[] = [];
  let removed: string[] = [];
  if (patch.product_ids !== undefined) {
    const existing = await ctx.db
      .select({ productId: projectProducts.productId })
      .from(projectProducts)
      .where(
        and(
          eq(projectProducts.projectId, id),
          ofTenant(projectProducts.tenantId, current.tenantId),
        ),
      );
    const existingSet = new Set(existing.map((row) => row.productId));
    const requestedSet = new Set(patch.product_ids);
    added = patch.product_ids.filter((pid) => !existingSet.has(pid));
    removed = [...existingSet].filter((pid) => !requestedSet.has(pid));
    await assertProductsHeldByOwner(ctx.db, current.tenantId, ownerId, added);
  }

  // Status funnel manual hanya berlaku bila berbeda dari yang tersimpan, supaya
  // form yang selalu mengirim status tidak menimpa status turunan stage.
  const explicitStatus =
    patch.funnel_status !== undefined &&
    patch.funnel_status !== current.funnelStatus
      ? patch.funnel_status
      : null;

  // Stage: daftar `stage_keys` disamakan di batch yang sama dengan project.
  // Status Won/Lost menambah stage penutupnya; status lain menghapusnya.
  let stageStatements: BatchItem<"sqlite">[] = [];
  if (patch.stage_keys !== undefined || explicitStatus !== null) {
    const existingStages = await loadProjectStages(ctx.db, id);
    const baseKeys =
      patch.stage_keys ?? existingStages.map((stage) => stage.stage);
    stageStatements = stageSyncStatements(
      ctx,
      id,
      current.tenantId,
      existingStages,
      explicitStatus === null
        ? baseKeys
        : stageKeysForStatus(baseKeys, explicitStatus),
    );
  }

  const before: Record<string, unknown> = {};
  const after: Record<string, unknown> = {};
  for (const [field, column] of Object.entries(UPDATABLE)) {
    if (column in next) {
      before[field] = current[column];
      after[field] = next[column];
    }
  }
  if (explicitStatus !== null) {
    before.funnel_status = current.funnelStatus;
    after.funnel_status = explicitStatus;
  }
  const changes: Record<string, unknown> = { before, after };
  if (added.length > 0 || removed.length > 0) {
    changes.product_ids = { added, removed };
  }
  const projectChanged =
    Object.keys(next).length > 0 ||
    added.length > 0 ||
    removed.length > 0 ||
    explicitStatus !== null;
  if (!projectChanged && stageStatements.length === 0) {
    return getProject(ctx, id);
  }

  const statements: BatchItem<"sqlite">[] = [];
  if (projectChanged) {
    statements.push(
      ctx.db
        .update(projects)
        .set({ ...next, updatedAt: ctx.now })
        .where(
          and(
            eq(projects.id, id),
            ofTenant(projects.tenantId, current.tenantId),
          ),
        ),
      auditStatement(ctx, current.tenantId, "project", id, "update", changes),
    );
  }
  for (const chunk of chunkRows(removed, 2)) {
    statements.push(
      ctx.db
        .delete(projectProducts)
        .where(
          and(
            eq(projectProducts.projectId, id),
            inArray(projectProducts.productId, chunk),
            ofTenant(projectProducts.tenantId, current.tenantId),
          ),
        ),
    );
  }
  statements.push(...insertProductLinks(ctx.db, id, current.tenantId, added));
  statements.push(...stageStatements);
  if (explicitStatus !== null) {
    statements.push(
      funnelStatusStatement(ctx, id, current.tenantId, explicitStatus),
    );
  }
  try {
    await ctx.db.batch(statements as Statements);
  } catch (error) {
    throw toStageConflict(error);
  }
  return getProject(ctx, id);
}

/** Soft delete: `deleted_at` diisi. Snapshot dicatat di audit. */
export async function deleteProject(
  ctx: ServiceCtx,
  id: string,
): Promise<{ id: string }> {
  const current = await loadActiveProject(ctx, id);
  const snapshot = await getProject(ctx, id);
  if (!snapshot.can_delete) {
    throw new AppError(
      "forbidden",
      snapshot.divisions.length > 1
        ? "Deal bersama hanya bisa dihapus oleh tim asalnya. Tim Anda bisa melepas deal ini."
        : "Anda hanya dapat menghapus project milik sendiri.",
    );
  }
  await ctx.db.batch([
    ctx.db
      .update(projects)
      .set({ deletedAt: ctx.now })
      .where(
        and(eq(projects.id, id), ofTenant(projects.tenantId, current.tenantId)),
      ),
    auditStatement(ctx, current.tenantId, "project", id, "delete", {
      snapshot,
    }),
  ]);
  return { id };
}

/**
 * Divisi non-asal melepas deal bersama: deal tetap milik divisi lain, dan
 * divisi ini mendapat salinan deal (status, nilai, BANT, POC, catatan, dan
 * produk dengan nama sama yang dipegang owner-nya) atas nama owner divisinya.
 * Riwayat stage tidak disalin. Salinan hanya dibuat bila baris divisinya
 * masih ada saat batch dijalankan, jadi lepas dua kali tidak membuat dua
 * salinan. Dicatat di audit kedua divisi.
 */
export async function leaveSharedProject(
  ctx: ServiceCtx,
  id: string,
  input: ProjectLeaveInput,
): Promise<ProjectView> {
  // Salinan ditulis di tim ini dan harus terlihat setelahnya.
  assertTenantSelected(
    ctx,
    input.tenant_id,
    "Pilih tim ini di topbar untuk melepas deal atas namanya.",
  );
  const current = await loadActiveProject(ctx, id);
  const divisions = (await loadDivisionRows(ctx, [id])).get(id) ?? [];
  const leaving = divisions.find((row) => row.tenantId === input.tenant_id);
  if (!leaving) {
    throw new AppError("not_found", "Tim ini tidak ikut deal tersebut.");
  }
  if (leaving.tenantId === current.tenantId) {
    throw new AppError(
      "conflict",
      "Tim asal tidak bisa melepas deal. Tim lain yang bergabung bisa melepasnya.",
    );
  }
  if (!canActForDivision(ctx, leaving)) {
    throw new AppError(
      "forbidden",
      "Hanya owner tim ini atau atasannya yang bisa melepas deal.",
    );
  }
  if (current.isClosed) {
    throw new AppError(
      "conflict",
      "Deal sudah selesai, jadi tidak bisa dilepas lagi.",
    );
  }
  await assertActiveMember(ctx, leaving.tenantId, leaving.ownerId, {
    field: "tenant_id",
    staffOnly: true,
  });

  // Produk salinan: nama sama (tanpa beda huruf besar/kecil), aktif, dan
  // dipegang owner divisi ini di timnya (aturan yang sama dengan project baru).
  const sourceNames = (
    await ctx.db
      .select({ name: sql<string>`lower(${products.name})` })
      .from(projectProducts)
      .innerJoin(products, eq(products.id, projectProducts.productId))
      .where(eq(projectProducts.projectId, id))
  ).map((row) => row.name);
  const copyProductIds =
    sourceNames.length === 0
      ? []
      : (
          await ctx.db
            .select({ id: products.id })
            .from(personnelProducts)
            .innerJoin(products, eq(products.id, personnelProducts.productId))
            .where(
              and(
                eq(personnelProducts.personnelId, leaving.ownerId),
                ofTenant(personnelProducts.tenantId, leaving.tenantId),
                ofTenant(products.tenantId, leaving.tenantId),
                eq(products.active, true),
                sql`lower(${products.name}) IN (${sqlList(sourceNames)})`,
              ),
            )
        ).map((row) => row.id);
  if (copyProductIds.length === 0) {
    throw new AppError(
      "conflict",
      `${leaving.ownerShortName} belum memegang produk deal ini di tim Anda. Atur produknya dulu, lalu lepas deal lagi.`,
    );
  }

  const copyId = crypto.randomUUID();
  const copy = {
    customer_id: current.customerId,
    owner_id: leaving.ownerId,
    sales_person_id: current.salesPersonId,
    sales_division_id: current.salesDivisionId,
    deal_value: current.dealValue,
    deal_currency: current.dealCurrency,
    bant_budget: current.bantBudget,
    bant_authority: current.bantAuthority,
    bant_need: current.bantNeed,
    bant_timeline: current.bantTimeline,
    poc_start: current.pocStart,
    poc_end: current.pocEnd,
    poc_result: current.pocResult,
    notes: current.notes,
    funnel_status: current.funnelStatus,
    deal_type: current.dealType,
    target_close_month: current.targetCloseMonth,
    distributor: current.distributor,
    deal_reg: current.dealReg,
    project_name: current.projectName,
    product_ids: copyProductIds,
  };
  const divisionStillJoined = sql`EXISTS (SELECT 1 FROM project_divisions WHERE project_id = ${id} AND tenant_id = ${leaving.tenantId})`;
  const copyExists = sql`EXISTS (SELECT 1 FROM projects WHERE id = ${copyId})`;
  const left = {
    division_left: {
      tenant_id: leaving.tenantId,
      owner_id: leaving.ownerId,
      copy_id: copyId,
    },
  };
  const [inserted] = await ctx.db.batch([
    // Kolom mengikuti urutan definisi tabel `projects` (insert...select Drizzle).
    ctx.db.insert(projects).select(
      sql`SELECT ${copyId}, ${copy.customer_id}, ${copy.owner_id}, ${copy.sales_person_id}, ${copy.sales_division_id}, ${copy.deal_value}, ${copy.deal_currency}, ${copy.bant_budget}, ${copy.bant_authority}, ${copy.bant_need}, ${copy.bant_timeline}, ${copy.poc_start}, ${copy.poc_end}, ${copy.poc_result}, ${copy.notes}, NULL, 0, ${copy.funnel_status}, ${ctx.actor.personnelId}, ${ctx.now}, ${ctx.now}, NULL, ${leaving.tenantId}, NULL, ${copy.deal_type}, ${copy.target_close_month}, ${copy.distributor}, ${copy.deal_reg}, ${copy.project_name}
        WHERE ${divisionStillJoined}`,
    ),
    ...copyProductIds.map((productId) =>
      ctx.db
        .insert(projectProducts)
        .select(
          sql`SELECT ${copyId}, ${productId}, ${leaving.tenantId} WHERE ${copyExists}`,
        ),
    ),
    ctx.db
      .delete(projectDivisions)
      .where(
        and(
          eq(projectDivisions.projectId, id),
          eq(projectDivisions.tenantId, leaving.tenantId),
        ),
      ),
    auditStatement(
      ctx,
      leaving.tenantId,
      "project",
      copyId,
      "create",
      { after: { ...copy, copied_from: id } },
      { applied: copyExists },
    ),
    auditStatement(ctx, leaving.tenantId, "project", id, "update", left, {
      applied: copyExists,
    }),
    auditStatement(ctx, current.tenantId, "project", id, "update", left, {
      applied: copyExists,
    }),
  ]);
  if (changesOf(inserted) === 0) {
    throw new AppError(
      "conflict",
      "Tim ini baru saja melepas deal tersebut. Muat ulang halaman.",
    );
  }
  return getProject(ctx, copyId);
}

/**
 * `POST /api/projects/bulk`: ubah beberapa deal sekaligus. Setiap deal lewat
 * `updateProject` (izin, validasi, audit per deal); satu deal gagal tidak
 * membatalkan yang lain.
 */
export async function bulkUpdateProjects(
  ctx: ServiceCtx,
  input: ProjectBulkUpdateInput,
): Promise<{ items: BulkResultItem[] }> {
  const items: BulkResultItem[] = [];
  for (const id of input.ids) {
    try {
      await updateProject(ctx, id, input.patch);
      items.push({ id, ok: true, error: null });
    } catch (error) {
      items.push({
        id,
        ok: false,
        error: error instanceof AppError ? error.message : "Gagal disimpan.",
      });
      if (!(error instanceof AppError)) {
        console.log(
          JSON.stringify({
            level: "error",
            event: "bulk_update_failed",
            projectId: id,
          }),
        );
      }
    }
  }
  return { items };
}
