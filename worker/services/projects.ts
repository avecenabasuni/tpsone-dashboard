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
  inArray,
  isNull,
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
import { normalizeName } from "../../shared/normalize";
import {
  isPocRangeValid,
  POC_END_MESSAGE,
  type ProjectCreateInput,
  type ProjectListQuery,
  type ProjectUpdateInput,
} from "../../shared/schemas/project";
import { stageOf } from "../../shared/stages";
import type {
  PersonnelProduct,
  ProjectDetailView,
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
  canEditSharedProject,
  canManageOthers,
  type ProjectDivisionAccess,
} from "../policy";
import { auditStatement } from "./audit";
import type { ServiceCtx } from "./context";
import { loadSettings } from "./settings";
import { stageSyncStatements, toStageConflict } from "./stage-rules";
import {
  assertActiveMember,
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

/** Tanggal stage penutup. Hanya ada satu per project (migrasi 0007). */
const closedOnExpr = sql<
  string | null
>`(SELECT MIN(ps.date) FROM project_stages ps WHERE ps.project_id = ${projects.id} AND ps.stage IN ('close_won', 'close_lost'))`;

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

/**
 * Peran actor dan owner setiap divisi untuk sekumpulan project (sudah dimuat
 * lewat scope), untuk `canEditSharedProject`. Tanpa N+1.
 */
export async function loadDivisionAccess(
  ctx: ServiceCtx,
  projectIds: string[],
): Promise<Map<string, ProjectDivisionAccess[]>> {
  const grouped = new Map<string, ProjectDivisionAccess[]>(
    projectIds.map((id) => [id, []]),
  );
  for (const chunk of chunkRows(projectIds, 1)) {
    const rows = await ctx.db
      .select({
        projectId: projectDivisions.projectId,
        tenantId: projectDivisions.tenantId,
        ownerId: projectDivisions.ownerId,
      })
      .from(projectDivisions)
      .where(inArray(projectDivisions.projectId, chunk));
    for (const row of rows) {
      grouped
        .get(row.projectId)
        ?.push({ role: roleIn(ctx, row.tenantId), ownerId: row.ownerId });
    }
  }
  return grouped;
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
  divisions: ProjectDivisionAccess[],
  ctx: ServiceCtx,
  aging: AgingContext,
): ProjectView {
  const p = row.project;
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
  const divisionMap = await loadDivisionAccess(ctx, [id]);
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
    term ? containsLike(customers.normalizedName, term) : undefined,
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
  const divisionMap = await loadDivisionAccess(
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

export async function createProject(
  ctx: ServiceCtx,
  input: ProjectCreateInput,
): Promise<ProjectView> {
  const tenantId = resolveWriteTenant(ctx, input.tenant_id);
  const role = roleIn(ctx, tenantId);
  if (!canCreateInTenant(ctx.actor, role)) {
    throw new AppError(
      "forbidden",
      "Anda tidak dapat menambah project di tim ini.",
    );
  }

  // Tanpa bawahan: pemilik selalu dirinya, apa pun nilai yang dikirim client.
  let ownerId = ctx.actor.personnelId;
  if (canManageOthers(ctx.actor, ctx.org)) {
    if (!input.owner_id) {
      throw invalid("owner_id", "Pemilik project wajib dipilih.");
    }
    if (!canAssignOwner(ctx.actor, role, ctx.org, input.owner_id)) {
      throw invalid(
        "owner_id",
        "Pemilik harus Anda sendiri atau bawahan Anda.",
      );
    }
    ownerId = input.owner_id;
  }
  await assertActiveMember(ctx, tenantId, ownerId, {
    field: "owner_id",
    staffOnly: true,
  });
  await assertCustomerExists(ctx.db, input.customer_id);
  await assertProductsHeldByOwner(ctx.db, tenantId, ownerId, input.product_ids);

  const salesPersonId = input.sales_person_id;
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
    isClosed: false,
    createdBy: ctx.actor.personnelId,
    createdAt: ctx.now,
    updatedAt: ctx.now,
    deletedAt: null,
    tenantId,
  };

  const createStatements: Statements = [
    ctx.db.insert(projects).values(row),
    ...insertProductLinks(ctx.db, id, tenantId, input.product_ids),
    ...stageSyncStatements(ctx, id, tenantId, [], input.stage_keys),
    auditStatement(ctx, tenantId, "project", id, "create", {
      after: {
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
        product_ids: input.product_ids,
      },
    }),
  ];
  try {
    await ctx.db.batch(createStatements);
  } catch (error) {
    throw toStageConflict(error);
  }
  return getProject(ctx, id);
}

/** Kolom yang bisa diubah lewat PATCH (selain produk). */
const UPDATABLE = {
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
    "notes",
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

  // Stage: daftar `stage_keys` disamakan di batch yang sama dengan project.
  let stageStatements: BatchItem<"sqlite">[] = [];
  if (patch.stage_keys !== undefined) {
    const existingStages = await loadProjectStages(ctx.db, id);
    stageStatements = stageSyncStatements(
      ctx,
      id,
      current.tenantId,
      existingStages,
      patch.stage_keys,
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
  const changes: Record<string, unknown> = { before, after };
  if (added.length > 0 || removed.length > 0) {
    changes.product_ids = { added, removed };
  }
  const projectChanged =
    Object.keys(next).length > 0 || added.length > 0 || removed.length > 0;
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
  if (!(await canEditLoadedProject(ctx, id))) {
    throw new AppError(
      "forbidden",
      "Anda hanya dapat menghapus project milik sendiri.",
    );
  }
  const snapshot = await getProject(ctx, id);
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
