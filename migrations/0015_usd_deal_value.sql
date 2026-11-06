-- Deal value disimpan dalam USD (dolar penuh), bukan rupiah.
-- Nilai lama (rupiah) dikonversi dengan kurs acuan awal Rp16.500 per USD dan
-- dibulatkan ke dolar terdekat. Kurs yang sama di-seed ke `app_settings`
-- (`usd_idr_rate`) dan bisa diubah admin di Settings tanpa mengubah data lama.
ALTER TABLE `projects` RENAME COLUMN `deal_value_idr` TO `deal_value_usd`;--> statement-breakpoint
UPDATE `projects` SET `deal_value_usd` = CAST(ROUND(`deal_value_usd` / 16500.0) AS INTEGER);--> statement-breakpoint
INSERT OR IGNORE INTO `app_settings` (`key`, `value_json`, `updated_at`, `updated_by`)
VALUES ('usd_idr_rate', '16500', 1793923200000, NULL);
