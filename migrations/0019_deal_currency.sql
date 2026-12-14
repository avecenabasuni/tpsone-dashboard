-- Deal value per project bisa Rupiah atau USD. Project lama tetap USD. Kurs usd_idr_rate dihapus.
ALTER TABLE `projects` ADD `deal_currency` text DEFAULT 'IDR' NOT NULL;--> statement-breakpoint
UPDATE `projects` SET `deal_currency` = 'USD';--> statement-breakpoint
ALTER TABLE `projects` RENAME COLUMN `deal_value_usd` TO `deal_value`;--> statement-breakpoint
DELETE FROM `app_settings` WHERE `key` = 'usd_idr_rate';
