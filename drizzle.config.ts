import { defineConfig } from "drizzle-kit";

// Konfigurasi drizzle-kit untuk D1 (SQLite).
// `drizzle-kit generate` menghasilkan file `.sql` datar di `migrations/`
// yang diterapkan dengan `wrangler d1 migrations apply`.
export default defineConfig({
  dialect: "sqlite",
  out: "migrations",
  schema: ["./worker/db/schema.ts", "./worker/db/auth-schema.ts"],
});
