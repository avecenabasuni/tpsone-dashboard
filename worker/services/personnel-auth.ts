// Query personnel untuk autentikasi (allowlist login dan middleware session).
//
// Berjalan sebelum ada actor, jadi tidak memakai `ServiceCtx`.
import { eq } from "drizzle-orm";
import { type Db, schema } from "../db/client";
import type { Personnel } from "../db/schema";

const { personnel, user } = schema;

/** Cari personnel lewat email. Email dinormalisasi ke huruf kecil. */
export async function findPersonnelByEmail(
  db: Db,
  email: string,
): Promise<Personnel | null> {
  const row = await db.query.personnel.findFirst({
    where: eq(personnel.email, email.trim().toLowerCase()),
  });
  return row ?? null;
}

/** Cari personnel yang tertaut ke user Better Auth (`personnel.user_id`). */
export async function findPersonnelByUserId(
  db: Db,
  userId: string,
): Promise<Personnel | null> {
  const row = await db.query.personnel.findFirst({
    where: eq(personnel.userId, userId),
  });
  return row ?? null;
}

/**
 * Cari personnel milik user lewat email user. Dipakai saat pembuatan session,
 * ketika `personnel.user_id` mungkin belum terisi.
 */
export async function findPersonnelForUser(
  db: Db,
  userId: string,
): Promise<Personnel | null> {
  const rows = await db
    .select({ personnel })
    .from(user)
    .innerJoin(personnel, eq(personnel.email, user.email))
    .where(eq(user.id, userId))
    .limit(1);
  return rows[0]?.personnel ?? null;
}

/** Tautkan `personnel.user_id` ke user Better Auth. Idempoten. */
export async function linkPersonnelToUser(
  db: Db,
  personnelId: string,
  userId: string,
): Promise<void> {
  await db
    .update(personnel)
    .set({ userId })
    .where(eq(personnel.id, personnelId));
}
