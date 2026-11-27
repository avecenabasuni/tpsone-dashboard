// Service sales (account manager): pencarian dan find-or-create berdasarkan
// `normalized_name` per divisi (semua role, divisi wajib), serta rename dan
// merge (admin).
import { and, asc, eq, ne, type SQL, sql } from "drizzle-orm";
import { normalizeName } from "../../shared/normalize";
import { type MergeInput, SEARCH_LIMIT } from "../../shared/schemas/customer";
import type {
  SalesPersonCreateInput,
  SalesPersonRenameInput,
} from "../../shared/schemas/sales-person";
import type { FindOrCreateResult, SalesPersonView } from "../../shared/types";
import { type Db, schema } from "../db/client";
import { isUniqueConstraintError } from "../db/errors";
import { containsLike } from "../db/like";
import { AppError } from "../errors";
import { canRenameOrMergeMaster } from "../policy";
import { auditStatement } from "./audit";
import type { ServiceCtx } from "./context";

const { projects, salesPeople, salesDivisions } = schema;

/** Baris sales beserta divisinya (satu query dengan join). */
function selectSales(db: Db, where?: SQL) {
  return db
    .select({
      id: salesPeople.id,
      name: salesPeople.name,
      normalizedName: salesPeople.normalizedName,
      divisionId: salesDivisions.id,
      divisionCode: salesDivisions.code,
      divisionName: salesDivisions.name,
      createdAt: salesPeople.createdAt,
      updatedAt: salesPeople.updatedAt,
    })
    .from(salesPeople)
    .innerJoin(salesDivisions, eq(salesDivisions.id, salesPeople.divisionId))
    .where(where);
}

type SalesRow = Awaited<ReturnType<typeof selectSales>>[number];

function toView(row: SalesRow): SalesPersonView {
  return {
    id: row.id,
    name: row.name,
    normalized_name: row.normalizedName,
    division: {
      id: row.divisionId,
      code: row.divisionCode,
      name: row.divisionName,
    },
    created_at: row.createdAt,
    updated_at: row.updatedAt,
  };
}

export async function loadSalesPerson(
  db: Db,
  id: string,
): Promise<SalesPersonView> {
  const [row] = await selectSales(db, eq(salesPeople.id, id)).limit(1);
  if (!row) {
    throw new AppError("not_found", "Sales tidak ditemukan.");
  }
  return toView(row);
}

async function findByNormalized(
  db: Db,
  normalizedName: string,
  divisionId: string,
): Promise<SalesPersonView | null> {
  const [row] = await selectSales(
    db,
    and(
      eq(salesPeople.normalizedName, normalizedName),
      eq(salesPeople.divisionId, divisionId),
    ),
  ).limit(1);
  return row ? toView(row) : null;
}

/** Maksimal 20 sales yang cocok, opsional dibatasi satu divisi. */
export async function searchSalesPeople(
  ctx: ServiceCtx,
  query: { q: string; divisionId?: string },
): Promise<SalesPersonView[]> {
  const term = normalizeName(query.q);
  const rows = await selectSales(
    ctx.db,
    and(
      term ? containsLike(salesPeople.normalizedName, term) : undefined,
      query.divisionId
        ? eq(salesPeople.divisionId, query.divisionId)
        : undefined,
    ),
  )
    .orderBy(asc(salesPeople.name), asc(salesDivisions.code))
    .limit(SEARCH_LIMIT);
  return rows.map(toView);
}

/**
 * Pakai sales dengan `normalized_name` yang sama di divisi yang sama jika
 * sudah ada. Sales baru hanya boleh dibuat di divisi aktif.
 */
export async function findOrCreateSalesPerson(
  ctx: ServiceCtx,
  input: SalesPersonCreateInput,
): Promise<FindOrCreateResult<SalesPersonView>> {
  const normalizedName = normalizeName(input.name);
  const existing = await findByNormalized(
    ctx.db,
    normalizedName,
    input.division_id,
  );
  if (existing) {
    return { item: existing, created: false };
  }

  const division = await ctx.db.query.salesDivisions.findFirst({
    where: eq(salesDivisions.id, input.division_id),
  });
  if (!division?.active) {
    throw new AppError("validation", "Input tidak valid", {
      division_id: "Divisi tidak ditemukan atau nonaktif.",
    });
  }

  const id = crypto.randomUUID();
  try {
    await ctx.db.batch([
      ctx.db.insert(salesPeople).values({
        id,
        name: input.name,
        normalizedName,
        divisionId: input.division_id,
        createdBy: ctx.actor.personnelId,
        createdAt: ctx.now,
        updatedAt: ctx.now,
      }),
      auditStatement(ctx, null, "sales_person", id, "create", {
        after: {
          name: input.name,
          normalized_name: normalizedName,
          division_id: input.division_id,
        },
      }),
    ]);
  } catch (error) {
    if (isUniqueConstraintError(error)) {
      const winner = await findByNormalized(
        ctx.db,
        normalizedName,
        input.division_id,
      );
      if (winner) {
        return { item: winner, created: false };
      }
    }
    throw error;
  }
  return { item: await loadSalesPerson(ctx.db, id), created: true };
}

function assertCanRenameOrMerge(actor: ServiceCtx["actor"]): void {
  if (!canRenameOrMergeMaster(actor)) {
    throw new AppError(
      "forbidden",
      "Hanya admin yang dapat me-rename atau merge sales.",
    );
  }
}

/**
 * Rename sales (admin). Bentrok `normalized_name` di divisi yang sama ditolak
 * 409 dengan saran merge.
 */
export async function renameSalesPerson(
  ctx: ServiceCtx,
  id: string,
  input: SalesPersonRenameInput,
): Promise<SalesPersonView> {
  assertCanRenameOrMerge(ctx.actor);
  const current = await loadSalesPerson(ctx.db, id);
  const normalizedName = normalizeName(input.name);
  const [clash] = await selectSales(
    ctx.db,
    and(
      eq(salesPeople.normalizedName, normalizedName),
      eq(salesPeople.divisionId, current.division.id),
      ne(salesPeople.id, id),
    ),
  ).limit(1);
  if (clash) {
    const message = `Nama bentrok dengan sales "${clash.name}" di divisi ${clash.divisionCode}. Gunakan merge untuk menggabungkan keduanya.`;
    throw new AppError("conflict", message, { name: message });
  }
  if (
    input.name === current.name &&
    normalizedName === current.normalized_name
  ) {
    return current;
  }
  try {
    await ctx.db.batch([
      ctx.db
        .update(salesPeople)
        .set({ name: input.name, normalizedName, updatedAt: ctx.now })
        .where(eq(salesPeople.id, id)),
      auditStatement(ctx, null, "sales_person", id, "update", {
        before: {
          name: current.name,
          normalized_name: current.normalized_name,
        },
        after: { name: input.name, normalized_name: normalizedName },
      }),
    ]);
  } catch (error) {
    if (isUniqueConstraintError(error)) {
      throw new AppError(
        "conflict",
        "Nama bentrok dengan sales lain di divisi yang sama. Gunakan merge.",
      );
    }
    throw error;
  }
  return loadSalesPerson(ctx.db, id);
}

/**
 * Merge sales `id` ke `intoId` (admin). Semua project dipindahkan, sumber
 * dihapus, dan audit dicatat dalam satu batch.
 *
 * Merge lintas divisi ditolak: divisi project adalah snapshot dari divisi
 * sales, sehingga memindahkan project ke sales di divisi lain akan membuat
 * keduanya tidak konsisten. Admin bisa merge di divisi yang sama saja.
 */
export async function mergeSalesPerson(
  ctx: ServiceCtx,
  id: string,
  input: MergeInput,
): Promise<SalesPersonView> {
  assertCanRenameOrMerge(ctx.actor);
  if (id === input.into_id) {
    throw new AppError("validation", "Input tidak valid", {
      into_id: "Sales tujuan harus berbeda dengan sumber.",
    });
  }
  const source = await loadSalesPerson(ctx.db, id);
  const target = await loadSalesPerson(ctx.db, input.into_id);
  if (source.division.id !== target.division.id) {
    throw new AppError("validation", "Input tidak valid", {
      into_id: `Merge hanya untuk sales di divisi yang sama (${source.division.code} vs ${target.division.code}).`,
    });
  }
  // Audit ditaruh pertama supaya `moved_projects` dihitung sebelum project
  // dipindahkan, di dalam batch yang sama.
  await ctx.db.batch([
    auditStatement(
      ctx,
      null,
      "sales_person",
      id,
      "merge",
      {
        source,
        into_id: target.id,
        into_name: target.name,
      },
      {
        moved_projects: sql`(select count(*) from ${projects} where ${projects.salesPersonId} = ${id})`,
      },
    ),
    ctx.db
      .update(projects)
      // `updated_at` project sengaja tidak diubah: merge adalah koreksi
      // master data, bukan perubahan project.
      .set({ salesPersonId: target.id })
      .where(eq(projects.salesPersonId, id)),
    ctx.db.delete(salesPeople).where(eq(salesPeople.id, id)),
    ctx.db
      .update(salesPeople)
      .set({ updatedAt: ctx.now })
      .where(eq(salesPeople.id, target.id)),
  ]);
  return loadSalesPerson(ctx.db, target.id);
}
