import path from "node:path";
import { cloudflareTest, readD1Migrations } from "@cloudflare/vitest-plugin";
import { defineConfig } from "vitest/config";

export default defineConfig({
  plugins: [
    cloudflareTest(async () => {
      // Migrasi dibaca di Node, lalu diteruskan ke runtime Workers lewat
      // binding khusus test supaya `test/setup/apply-migrations.ts` bisa
      // menerapkannya dengan `applyD1Migrations`.
      const migrations = await readD1Migrations(
        path.join(import.meta.dirname, "migrations"),
      );

      return {
        wrangler: { configPath: "./wrangler.jsonc" },
        miniflare: {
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
          },
        },
      };
    }),
  ],
  test: {
    setupFiles: ["./test/setup/apply-migrations.ts"],
    // File dijalankan satu per satu. Setiap file memuat Better Auth dan
    // Miniflare sendiri. Saat paralel, memori mesin developer (16 GB) habis dan
    // pemanasan di `beforeAll` melewati 30 detik. Waktu total hampir sama.
    fileParallelism: false,
  },
});
