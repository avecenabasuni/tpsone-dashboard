// Tipe `env` di test. `env` dari `cloudflare:workers` bertipe `Cloudflare.Env`,
// sedangkan nama secret dideklarasikan di `worker/env.d.ts` pada `Env` global.
// Di sini nama yang sama ditambahkan ke `Cloudflare.Env` (hanya nama, nilainya
// dummy dari `vitest.config.ts`), ditambah binding khusus test.
import type { D1Migration } from "@cloudflare/vitest-plugin";

declare global {
  namespace Cloudflare {
    interface Env {
      /** Migrasi D1 hasil `readD1Migrations`, diisi `vitest.config.ts`. */
      TEST_MIGRATIONS: D1Migration[];
      BETTER_AUTH_URL: string;
      BETTER_AUTH_SECRET: string;
      GOOGLE_CLIENT_ID: string;
      GOOGLE_CLIENT_SECRET: string;
      OPENROUTER_API_KEY: string;
      AI_PROVIDER_SECRET: string;
      /** D1 kosong khusus test migrasi (tidak dimigrasi setup global). */
      MIGRATION_TEST_DB: D1Database;
      /** Jumlah iterasi property test D1 dari `process.env.FC_RUNS`, boleh kosong. */
      FC_RUNS: string;
      INDEX_CSS: string;
    }
  }
}
