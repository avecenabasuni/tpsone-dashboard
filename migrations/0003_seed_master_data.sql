-- Seed master data (design.md, Requirement 4.1).
--
-- Lima divisi penjualan dengan `name` sama dengan `code`, dan settings default
-- non-rahasia. Produk dan penugasan produk sengaja TIDAK di-seed: daftar produk
-- mulai kosong dan dikelola lewat dashboard.
--
-- `ai_model` tidak di-seed. Nilainya diisi admin saat Task 10 (AI).
-- Timestamp adalah epoch ms (UTC) tetap supaya migrasi deterministik.
-- `INSERT OR IGNORE` membuat seed aman diulang.

INSERT OR IGNORE INTO `sales_divisions` (`id`, `code`, `name`, `active`)
VALUES
  ('div_eri', 'ERI', 'ERI', 1),
  ('div_ci', 'CI', 'CI', 1),
  ('div_fsi', 'FSI', 'FSI', 1),
  ('div_isd', 'ISD', 'ISD', 1),
  ('div_cme', 'CME', 'CME', 1);
--> statement-breakpoint
INSERT OR IGNORE INTO `app_settings` (`key`, `value_json`, `updated_at`, `updated_by`)
VALUES
  ('ai_daily_limit', '50', 1735689600000, NULL),
  ('ai_zdr_only', 'false', 1735689600000, NULL),
  ('stale_days', '14', 1735689600000, NULL),
  ('poc_warn_days', '30', 1735689600000, NULL);
