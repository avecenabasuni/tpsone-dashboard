// Riwayat perubahan deal, disusun dari audit_log yang sudah ditulis setiap
// perubahan project dan stage-nya. Hanya untuk project yang terlihat oleh actor.
// ID di nilai lama/baru diganti nama supaya bisa dibaca orang.
import { and, desc, eq, inArray, or, sql } from "drizzle-orm";
import { STAGE_KEYS, type StageKey, stageOf } from "../../shared/stages";
import type { HistoryValue, ProjectHistoryEntry } from "../../shared/types";
import { D1_MAX_BOUND_PARAMS } from "../db/bulk";
import { schema } from "../db/client";
import type { ServiceCtx } from "./context";
import { loadVisibleProject } from "./project-comments";

const {
  auditLog,
  customers,
  personnel,
  products,
  projectStages,
  salesDivisions,
  salesPeople,
  tenants,
} = schema;

const HISTORY_LIMIT = 300;
const TEXT_MAX = 160;
const ID_CHUNK = D1_MAX_BOUND_PARAMS - 10;

type AuditRow = typeof auditLog.$inferSelect;
type Changes = Record<string, unknown>;

/** Field audit yang menyimpan ID, dan tabel nama penggantinya. */
const ID_FIELDS = {
  customer_id: "customer",
  owner_id: "personnel",
  sales_person_id: "sales_person",
  sales_division_id: "sales_division",
} as const;
type NameKind =
  | (typeof ID_FIELDS)[keyof typeof ID_FIELDS]
  | "product"
  | "tenant"
  /** Pelaku perubahan: nama pendek. */
  | "actor";

function record(value: unknown): Changes | null {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? (value as Changes)
    : null;
}

function strings(value: unknown): string[] {
  return Array.isArray(value)
    ? value.filter((v): v is string => typeof v === "string")
    : [];
}

function parse(row: AuditRow): Changes {
  try {
    return record(JSON.parse(row.changesJson)) ?? {};
  } catch {
    return {};
  }
}

/** Nilai primitif untuk ditampilkan; teks panjang dipotong. */
function primitive(value: unknown): HistoryValue {
  if (value === undefined || value === null) return null;
  if (typeof value === "number" || typeof value === "boolean") return value;
  const text = typeof value === "string" ? value : JSON.stringify(value);
  return text.length > TEXT_MAX ? `${text.slice(0, TEXT_MAX)}…` : text;
}

class NameBook {
  private readonly wanted = new Map<NameKind, Set<string>>();
  private readonly names = new Map<string, string>();

  want(kind: NameKind, id: unknown) {
    if (typeof id !== "string" || id === "") return;
    let set = this.wanted.get(kind);
    if (!set) {
      set = new Set();
      this.wanted.set(kind, set);
    }
    set.add(id);
  }

  name(kind: NameKind, id: unknown): HistoryValue {
    if (typeof id !== "string" || id === "") return null;
    return this.names.get(`${kind}:${id}`) ?? "(sudah dihapus)";
  }

  async load(ctx: ServiceCtx) {
    for (const [kind, ids] of this.wanted) {
      const all = [...ids];
      for (let i = 0; i < all.length; i += ID_CHUNK) {
        const chunk = all.slice(i, i + ID_CHUNK);
        for (const row of await lookup(ctx, kind, chunk)) {
          this.names.set(`${kind}:${row.id}`, row.name);
        }
      }
    }
  }
}

async function lookup(
  ctx: ServiceCtx,
  kind: NameKind,
  ids: string[],
): Promise<{ id: string; name: string }[]> {
  switch (kind) {
    case "customer":
      return ctx.db
        .select({ id: customers.id, name: customers.name })
        .from(customers)
        .where(inArray(customers.id, ids));
    case "personnel":
      return ctx.db
        .select({ id: personnel.id, name: personnel.fullName })
        .from(personnel)
        .where(inArray(personnel.id, ids));
    case "actor":
      return ctx.db
        .select({ id: personnel.id, name: personnel.shortName })
        .from(personnel)
        .where(inArray(personnel.id, ids));
    case "sales_person":
      return ctx.db
        .select({ id: salesPeople.id, name: salesPeople.name })
        .from(salesPeople)
        .where(inArray(salesPeople.id, ids));
    case "sales_division":
      return ctx.db
        .select({ id: salesDivisions.id, name: salesDivisions.name })
        .from(salesDivisions)
        .where(inArray(salesDivisions.id, ids));
    case "product":
      return ctx.db
        .select({ id: products.id, name: products.name })
        .from(products)
        .where(inArray(products.id, ids));
    case "tenant":
      return ctx.db
        .select({ id: tenants.id, name: tenants.name })
        .from(tenants)
        .where(inArray(tenants.id, ids));
  }
}

const isStageKey = (key: unknown): key is StageKey =>
  typeof key === "string" && (STAGE_KEYS as readonly string[]).includes(key);

function stageLabel(key: unknown): string | null {
  return isStageKey(key) ? stageOf(key).label : null;
}

export async function getProjectHistory(
  ctx: ServiceCtx,
  projectId: string,
): Promise<{ items: ProjectHistoryEntry[] }> {
  await loadVisibleProject(ctx, projectId);
  const stages = await ctx.db
    .select({ id: projectStages.id, stage: projectStages.stage })
    .from(projectStages)
    .where(eq(projectStages.projectId, projectId));
  const stageById = new Map<string, string>(stages.map((s) => [s.id, s.stage]));
  // Stage yang sudah dihapus: ID-nya dari snapshot hapus, supaya perubahan
  // tanggal sebelum dihapus tetap tampil (baris update tidak memuat project_id).
  const removed = await ctx.db
    .select({
      id: auditLog.entityId,
      stage: sql<
        string | null
      >`json_extract(${auditLog.changesJson}, '$.snapshot.stage')`,
    })
    .from(auditLog)
    .where(
      and(
        eq(auditLog.entity, "project_stage"),
        eq(auditLog.action, "delete"),
        sql`json_extract(${auditLog.changesJson}, '$.snapshot.project_id') = ${projectId}`,
      ),
    );
  for (const row of removed) {
    if (row.stage && !stageById.has(row.id)) stageById.set(row.id, row.stage);
  }
  const stageIds = [...stageById.keys()].slice(0, ID_CHUNK);

  const stageMatch = or(
    sql`json_extract(${auditLog.changesJson}, '$.project_id') = ${projectId}`,
    sql`json_extract(${auditLog.changesJson}, '$.snapshot.project_id') = ${projectId}`,
    ...(stageIds.length > 0 ? [inArray(auditLog.entityId, stageIds)] : []),
  );
  const rows = await ctx.db
    .select()
    .from(auditLog)
    .where(
      or(
        and(eq(auditLog.entity, "project"), eq(auditLog.entityId, projectId)),
        and(eq(auditLog.entity, "project_stage"), stageMatch),
      ),
    )
    .orderBy(desc(auditLog.at), desc(auditLog.id))
    .limit(HISTORY_LIMIT);

  // Join/lepas deal bersama menulis satu baris audit per tim: tampilkan sekali.
  const seen = new Set<string>();
  const kept: { row: AuditRow; changes: Changes }[] = [];
  for (const row of rows) {
    const changes = parse(row);
    if (changes.applied === false) continue;
    const key = `${row.entity}|${row.entityId}|${row.action}|${row.at}|${row.actorPersonnelId}|${row.changesJson}`;
    if (seen.has(key)) continue;
    seen.add(key);
    kept.push({ row, changes });
  }

  const book = new NameBook();
  for (const { row, changes } of kept) {
    book.want("actor", row.actorPersonnelId);
    for (const side of [record(changes.before), record(changes.after)]) {
      if (!side) continue;
      for (const [field, kind] of Object.entries(ID_FIELDS)) {
        book.want(kind, side[field]);
      }
    }
    const productIds = record(changes.product_ids);
    for (const id of [
      ...strings(productIds?.added),
      ...strings(productIds?.removed),
    ]) {
      book.want("product", id);
    }
    for (const key of ["division_joined", "division_left"]) {
      const division = record(changes[key]);
      book.want("tenant", division?.tenant_id);
    }
  }
  await book.load(ctx);

  const items: ProjectHistoryEntry[] = [];
  for (const { row, changes } of kept) {
    const entry = toEntry(row, changes, book, stageById);
    if (entry) items.push(entry);
  }
  return { items };
}

function toEntry(
  row: AuditRow,
  changes: Changes,
  book: NameBook,
  stageById: Map<string, string>,
): ProjectHistoryEntry | null {
  const actorName = book.name("actor", row.actorPersonnelId);
  const base = {
    id: row.id,
    at: row.at,
    source: row.source,
    actor:
      typeof actorName === "string"
        ? { id: row.actorPersonnelId, short_name: actorName }
        : null,
  };

  if (row.entity === "project_stage") {
    const snapshot = record(changes.snapshot);
    if (row.action === "create") {
      return {
        ...base,
        kind: "stage_added",
        detail: stageLabel(changes.stage),
        changes: [
          { field: "date", before: null, after: primitive(changes.date) },
        ],
      };
    }
    if (row.action === "delete") {
      return {
        ...base,
        kind: "stage_removed",
        detail: stageLabel(snapshot?.stage),
        changes: [
          { field: "date", before: primitive(snapshot?.date), after: null },
        ],
      };
    }
    return {
      ...base,
      kind: "stage_changed",
      detail: stageLabel(stageById.get(row.entityId)),
      changes: [
        {
          field: "date",
          before: primitive(record(changes.before)?.date),
          after: primitive(record(changes.after)?.date),
        },
      ],
    };
  }

  if (row.action === "create") {
    const after = record(changes.after);
    return {
      ...base,
      kind: "created",
      detail:
        typeof after?.copied_from === "string"
          ? "Dibuat saat tim keluar dari deal bersama"
          : null,
      changes: [],
    };
  }
  if (row.action === "delete") {
    return { ...base, kind: "deleted", detail: null, changes: [] };
  }

  const joined = record(changes.division_joined);
  if (joined) {
    return {
      ...base,
      kind: "division_joined",
      detail: String(book.name("tenant", joined.tenant_id) ?? ""),
      changes: [],
    };
  }
  const left = record(changes.division_left);
  if (left) {
    return {
      ...base,
      kind: "division_left",
      detail: String(book.name("tenant", left.tenant_id) ?? ""),
      changes: [],
    };
  }

  const before = record(changes.before) ?? {};
  const after = record(changes.after) ?? {};
  const fields = [...new Set([...Object.keys(before), ...Object.keys(after)])];
  const list: ProjectHistoryEntry["changes"] = fields.map((field) => {
    const kind = ID_FIELDS[field as keyof typeof ID_FIELDS];
    return kind
      ? {
          field,
          before: book.name(kind, before[field]),
          after: book.name(kind, after[field]),
        }
      : {
          field,
          before: primitive(before[field]),
          after: primitive(after[field]),
        };
  });
  const productIds = record(changes.product_ids);
  const added = strings(productIds?.added);
  const removed = strings(productIds?.removed);
  if (added.length > 0 || removed.length > 0) {
    const names = (ids: string[]) =>
      ids.length > 0
        ? ids.map((id) => String(book.name("product", id))).join(", ")
        : null;
    list.push({
      field: "products",
      before: names(removed),
      after: names(added),
    });
  }
  if (list.length === 0) return null;
  return { ...base, kind: "updated", detail: null, changes: list };
}
