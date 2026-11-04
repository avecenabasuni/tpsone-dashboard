// Setup test (dijalankan sebelum setiap file test, lihat `vitest.config.ts`).
//
// Pola isolasi data:
// - Antar file test: storage terisolasi otomatis oleh plugin (per file).
// - Antar test dalam satu file: `reset()` menghapus seluruh data semua binding
//   (termasuk tabel D1), lalu migrasi diterapkan ulang. Setiap test mulai dari
//   database yang baru dimigrasi (termasuk seed personnel di migrasi 0001) dan
//   tidak bergantung pada urutan test.
//
// Migrasi dibaca di Node oleh `vitest.config.ts` (`readD1Migrations`) dan
// diteruskan lewat binding `TEST_MIGRATIONS`.
import { applyD1Migrations, reset } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { beforeEach } from "vitest";

beforeEach(async () => {
  await reset();
  await applyD1Migrations(env.DB, env.TEST_MIGRATIONS);
});
