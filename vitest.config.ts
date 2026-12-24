import { readFileSync } from "node:fs";
import path from "node:path";
import { cloudflareTest, readD1Migrations } from "@cloudflare/vitest-plugin";
import { defineConfig } from "vitest/config";

export default defineConfig({
  // Alias yang sama dengan vite.config.ts, untuk test yang merender komponen.
  resolve: {
    alias: {
      "@": path.join(import.meta.dirname, "src"),
      "@shared": path.join(import.meta.dirname, "shared"),
    },
  },
  plugins: [
    cloudflareTest(async () => {
      // Migrasi dibaca di Node, lalu diteruskan ke runtime Workers lewat
      // binding khusus test supaya `test/setup/apply-migrations.ts` bisa
      // menerapkannya dengan `applyD1Migrations`.
      const migrations = await readD1Migrations(
        path.join(import.meta.dirname, "migrations"),
      );

      return {
        wrangler: { configPath: "./test/wrangler.jsonc" },
        miniflare: {
          // D1 kedua khusus test migrasi 0018 (`test/integration/migration-0018.test.ts`).
          // Setup global hanya memigrasi `DB`, jadi database ini mulai kosong.
          // Binding `DB` dari wrangler.jsonc tetap ada (opsi digabung).
          d1Databases: { MIGRATION_TEST_DB: "migration-test-db" },
          // Binding di sini menimpa `vars` wrangler dan `.dev.vars`, jadi test
          // tidak pernah membaca secret asli. Semua nilai di bawah adalah
          // string dummy khusus test.
          bindings: {
            TEST_MIGRATIONS: migrations,
            BETTER_AUTH_SECRET: "test-only-secret-0123456789-abcdefghijklmnop",
            // http (bukan https) supaya nama cookie session tanpa prefix
            // `__Secure-`. Origin request test tidak berpengaruh ke cookie.
            BETTER_AUTH_URL: "http://localhost:5173",
            GOOGLE_CLIENT_ID: "test-google-client-id",
            GOOGLE_CLIENT_SECRET: "test-google-client-secret",
            OPENROUTER_API_KEY: "test-openrouter-api-key",
            AI_PROVIDER_SECRET: "test-only-ai-provider-secret-0123456789abcdef",
            // Jumlah iterasi property test yang butuh D1 (`test/helpers/fc-runs.ts`).
            // Runtime Workers tidak punya `process.env`, jadi nilainya dibaca di
            // Node lalu diteruskan sebagai binding. Kosong berarti default 20.
            FC_RUNS: process.env.FC_RUNS ?? "",
            // Vitest mengosongkan import CSS, jadi isinya dibaca di Node
            // (`test/unit/motion-cost.test.ts`).
            INDEX_CSS: readFileSync(
              path.join(import.meta.dirname, "src/index.css"),
              "utf8",
            ),
          },
        },
      };
    }),
  ],
  test: {
    // Better Auth melaporkan satu unhandled rejection di runtime Workers saat
    // `auth.api.getAccessToken` gagal me-refresh token (APIError
    // FAILED_TO_GET_ACCESS_TOKEN), padahal error itu sudah ditangkap pemanggil
    // (`worker/google/token.ts`). Hanya error persis itu yang diabaikan.
    // Hal yang sama untuk model tiruan yang sengaja gagal di test chat
    // (`failingModel`, pesan "OpenRouter down"): runtime Workers melaporkan
    // penolakan promise internal AI SDK padahal error sudah dikirim ke stream.
    onUnhandledError(error) {
      if (error.message === "OpenRouter down") return false;
      const body = (error as { body?: { code?: string } }).body;
      if (
        error.name === "APIError" &&
        body?.code === "FAILED_TO_GET_ACCESS_TOKEN"
      ) {
        return false;
      }
    },
    setupFiles: ["./test/setup/apply-migrations.ts"],
    // File dijalankan satu per satu. Setiap file memuat Better Auth dan
    // Miniflare sendiri. Saat paralel, memori mesin developer (16 GB) habis dan
    // pemanasan di `beforeAll` melewati 30 detik. Waktu total hampir sama.
    fileParallelism: false,
  },
});
