// Service sales (account manager): pencarian dan find-or-create berdasarkan
// `normalized_name` per divisi. Semua role boleh membuat sales, divisi wajib.
import { and, asc, eq, type SQL } from "drizzle-orm";
import { normalizeName } from "../../shared/normalize";
import { SEARCH_LIMIT } from "../../shared/schemas/customer";
import type { SalesPersonCreateInput } from "../../shared/schemas/sales-person";
import type { FindOrCreateResult, SalesPersonView } from "../../shared/types";
import { type Db, schema } from "../db/client";
import { isUniqueConstraintError } from "../db/errors";
import { containsLike } from "../db/like";
import { AppError } from "../errors";
import { auditStatement } from "./audit";
import type { ServiceCtx } from "./context";

const { salesPeople, salesDivisions } = schema;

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
      auditStatement(ctx, "sales_person", id, "create", {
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
