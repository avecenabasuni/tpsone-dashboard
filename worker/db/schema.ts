// Tabel aplikasi (Drizzle sqlite).
//
// Konvensi (design.md):
// - Primary key berupa text UUID (`crypto.randomUUID()`); baris seed memakai ID
//   tetap yang mudah dibaca (contoh `psn_rizki_soeharto`).
// - Timestamp berupa integer epoch ms (UTC). Service mengisinya dari `ctx.now`.
// - Boolean berupa integer 0/1 (`mode: "boolean"`).
// - Enum berupa text, divalidasi zod di boundary (SQLite tidak menegakkan enum).
//
// Tabel Better Auth (user, session, account, verification) ada di auth-schema.ts.
import { sql } from "drizzle-orm";
import { integer, sqliteTable, text } from "drizzle-orm/sqlite-core";
import { user } from "./auth-schema";

/**
 * Anggota tim TPS. Dipetakan ke akun Better Auth lewat `userId` saat login
 * pertama. Hanya personnel aktif ber-email `@berca.co.id` yang boleh masuk.
 */
export const personnel = sqliteTable("personnel", {
  id: text("id").primaryKey(),
  email: text("email").notNull().unique(),
  fullName: text("full_name").notNull(),
  shortName: text("short_name").notNull(),
  title: text("title"),
  role: text("role", { enum: ["staff", "manager"] }).notNull(),
  isAdmin: integer("is_admin", { mode: "boolean" }).notNull().default(false),
  active: integer("active", { mode: "boolean" }).notNull().default(true),
  userId: text("user_id").references(() => user.id, { onDelete: "set null" }),
  createdAt: integer("created_at")
    .notNull()
    .default(sql`(cast(unixepoch('subsecond') * 1000 as integer))`),
  updatedAt: integer("updated_at")
    .notNull()
    .default(sql`(cast(unixepoch('subsecond') * 1000 as integer))`),
});

export type Personnel = typeof personnel.$inferSelect;
export type NewPersonnel = typeof personnel.$inferInsert;
