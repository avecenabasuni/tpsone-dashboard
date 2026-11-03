// Klien Drizzle untuk D1.
//
// `getDb(env)` menggabungkan schema aplikasi (schema.ts) dan schema Better Auth
// (auth-schema.ts) menjadi satu instance Drizzle yang dipakai service dan
// adapter Better Auth.
import { drizzle } from "drizzle-orm/d1";
import * as authSchema from "./auth-schema";
import * as appSchema from "./schema";

export const schema = { ...authSchema, ...appSchema };

export function getDb(env: Env) {
  return drizzle(env.DB, { schema });
}

export type Db = ReturnType<typeof getDb>;
