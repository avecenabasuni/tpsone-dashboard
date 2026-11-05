// Daftar tim (personnel aktif beserta produknya) untuk prompt dan tool AI.
import { and, asc, eq } from "drizzle-orm";
import { schema } from "../db/client";
import type { TeamMember } from "../google/scope";
import type { ServiceCtx } from "./context";

export type TeamPerson = TeamMember & { products: string[] };

const { personnel, personnelProducts, products } = schema;

/** Personnel aktif dan produk aktif yang dipegang, dimuat dalam satu batch. */
export async function loadTeam(ctx: ServiceCtx): Promise<TeamPerson[]> {
  const [people, links] = await ctx.db.batch([
    ctx.db
      .select({
        id: personnel.id,
        email: personnel.email,
        fullName: personnel.fullName,
        shortName: personnel.shortName,
        role: personnel.role,
      })
      .from(personnel)
      .where(eq(personnel.active, true))
      .orderBy(asc(personnel.fullName)),
    ctx.db
      .select({
        personnelId: personnelProducts.personnelId,
        name: products.name,
      })
      .from(personnelProducts)
      .innerJoin(products, eq(products.id, personnelProducts.productId))
      .where(and(eq(products.active, true)))
      .orderBy(asc(products.name)),
  ]);

  const byPerson = new Map<string, string[]>();
  for (const link of links) {
    const list = byPerson.get(link.personnelId) ?? [];
    list.push(link.name);
    byPerson.set(link.personnelId, list);
  }
  return people.map((person) => ({
    ...person,
    email: person.email.toLowerCase(),
    products: byPerson.get(person.id) ?? [],
  }));
}
