import { createMiddleware } from "hono/factory";
import type { Actor } from "../../shared/types";
import { getDb } from "../db/client";
import { AppError } from "../errors";
import { findPersonnelByUserId } from "../services/personnel-auth";
import type { RequestIdVariables } from "./request-id";

/** Variabel Hono yang di-set `withSession`. */
export type SessionVariables = {
  actor: Actor;
};

/**
 * Mewajibkan session valid dan personnel aktif.
 *
 * Session dibaca lewat Better Auth (memakai cookie cache 5 menit), tetapi
 * `personnel` dimuat dari D1 di setiap request. Dengan begitu personnel yang
 * dinonaktifkan langsung ditolak (401) walaupun cookie session lamanya masih
 * berlaku. Hasilnya disimpan di `c.var.actor`.
 *
 * `./auth` diimpor dinamis supaya graf better-auth hanya dimuat pada request
 * yang butuh session (lihat catatan di `worker/index.ts`).
 */
export const withSession = createMiddleware<{
  Bindings: Env;
  Variables: RequestIdVariables & SessionVariables;
}>(async (c, next) => {
  // Tanpa header Cookie tidak mungkin ada session: tolak tanpa memuat dan
  // menginisialisasi Better Auth (hemat CPU untuk request anonim).
  if (!c.req.header("cookie")) {
    throw new AppError("unauthorized", "Silakan masuk terlebih dahulu.");
  }

  const { createAuth } = await import("../auth");
  const auth = createAuth(c.env);
  const session = await auth.api.getSession({ headers: c.req.raw.headers });

  if (!session) {
    throw new AppError("unauthorized", "Silakan masuk terlebih dahulu.");
  }

  const person = await findPersonnelByUserId(getDb(c.env), session.user.id);

  if (!person) {
    throw new AppError("unauthorized", "Akun Anda belum terdaftar.");
  }
  if (!person.active) {
    throw new AppError("unauthorized", "Akun Anda dinonaktifkan.");
  }

  c.set("actor", {
    personnelId: person.id,
    userId: session.user.id,
    email: person.email,
    fullName: person.fullName,
    shortName: person.shortName,
    role: person.role,
    isAdmin: person.isAdmin,
  });

  await next();
});
