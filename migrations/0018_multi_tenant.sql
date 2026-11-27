-- 0018_multi_tenant.sql
-- Multi-tenant: semua data lama masuk ke Tenant_Pertama "TPS 1" (tnt_tps1).
-- Kolom tenant_id nullable di DB (SQLite tidak mengizinkan ADD COLUMN NOT NULL
-- dengan REFERENCES), wajib di Drizzle, dan di-backfill di file ini.
-- Timestamp tetap supaya hasil lokal dan remote sama.

CREATE TABLE `tenants` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`status` text DEFAULT 'active' NOT NULL,
	`archived_at` integer,
	`created_by` text,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`created_by`) REFERENCES `personnel`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `tenants_name_lower_uq` ON `tenants` (lower("name"));--> statement-breakpoint
CREATE TABLE `tenant_members` (
	`tenant_id` text NOT NULL,
	`personnel_id` text NOT NULL,
	`is_tenant_admin` integer DEFAULT false NOT NULL,
	`active` integer DEFAULT true NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	PRIMARY KEY(`tenant_id`, `personnel_id`),
	FOREIGN KEY (`tenant_id`) REFERENCES `tenants`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`personnel_id`) REFERENCES `personnel`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `tenant_members_personnel_idx` ON `tenant_members` (`personnel_id`,`active`);--> statement-breakpoint
CREATE INDEX `tenant_members_tenant_active_idx` ON `tenant_members` (`tenant_id`,`active`);--> statement-breakpoint
CREATE TABLE `personnel_tenant_selections` (
	`personnel_id` text NOT NULL,
	`tenant_id` text NOT NULL,
	PRIMARY KEY(`personnel_id`, `tenant_id`),
	FOREIGN KEY (`personnel_id`) REFERENCES `personnel`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`tenant_id`) REFERENCES `tenants`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
INSERT OR IGNORE INTO `tenants` (`id`, `name`, `status`, `archived_at`, `created_by`, `created_at`, `updated_at`)
VALUES ('tnt_tps1', 'TPS 1', 'active', NULL, NULL, 1795737600000, 1795737600000);--> statement-breakpoint

ALTER TABLE `products` ADD `tenant_id` text REFERENCES tenants(id);--> statement-breakpoint
ALTER TABLE `personnel_products` ADD `tenant_id` text REFERENCES tenants(id);--> statement-breakpoint
ALTER TABLE `projects` ADD `tenant_id` text REFERENCES tenants(id);--> statement-breakpoint
ALTER TABLE `project_products` ADD `tenant_id` text REFERENCES tenants(id);--> statement-breakpoint
ALTER TABLE `project_stages` ADD `tenant_id` text REFERENCES tenants(id);--> statement-breakpoint
ALTER TABLE `activities` ADD `tenant_id` text REFERENCES tenants(id);--> statement-breakpoint
ALTER TABLE `evidence` ADD `tenant_id` text REFERENCES tenants(id);--> statement-breakpoint
ALTER TABLE `audit_log` ADD `tenant_id` text;--> statement-breakpoint
ALTER TABLE `suggestions` ADD `sender_tenants_json` text;--> statement-breakpoint

UPDATE `products` SET `tenant_id` = 'tnt_tps1' WHERE `tenant_id` IS NULL;--> statement-breakpoint
UPDATE `personnel_products` SET `tenant_id` = 'tnt_tps1' WHERE `tenant_id` IS NULL;--> statement-breakpoint
UPDATE `projects` SET `tenant_id` = 'tnt_tps1' WHERE `tenant_id` IS NULL;--> statement-breakpoint
UPDATE `project_products` SET `tenant_id` = 'tnt_tps1' WHERE `tenant_id` IS NULL;--> statement-breakpoint
UPDATE `project_stages` SET `tenant_id` = 'tnt_tps1' WHERE `tenant_id` IS NULL;--> statement-breakpoint
UPDATE `activities` SET `tenant_id` = 'tnt_tps1' WHERE `tenant_id` IS NULL;--> statement-breakpoint
UPDATE `evidence` SET `tenant_id` = 'tnt_tps1' WHERE `tenant_id` IS NULL;--> statement-breakpoint
-- Audit lama untuk entitas Data_Per_Tenant (Req 18.5). Entitas lain tetap NULL.
UPDATE `audit_log` SET `tenant_id` = 'tnt_tps1'
WHERE `tenant_id` IS NULL AND `entity` IN ('project', 'project_stage', 'activity', 'product');--> statement-breakpoint
UPDATE `suggestions` SET `sender_tenants_json` = '[{"id":"tnt_tps1","name":"TPS 1"}]'
WHERE `sender_tenants_json` IS NULL;--> statement-breakpoint

-- Nama produk unik per Tenant (keputusan D1).
DROP INDEX IF EXISTS `products_name_unique`;--> statement-breakpoint
DROP INDEX IF EXISTS `products_name_lower_uq`;--> statement-breakpoint
CREATE UNIQUE INDEX `products_tenant_name_lower_uq` ON `products` (`tenant_id`, lower("name"));--> statement-breakpoint
CREATE INDEX `personnel_products_tenant_idx` ON `personnel_products` (`tenant_id`,`personnel_id`);--> statement-breakpoint
CREATE INDEX `projects_tenant_idx` ON `projects` (`tenant_id`,`is_closed`,`deleted_at`);--> statement-breakpoint
CREATE INDEX `project_products_tenant_idx` ON `project_products` (`tenant_id`);--> statement-breakpoint
CREATE INDEX `project_stages_tenant_idx` ON `project_stages` (`tenant_id`,`stage`,`date`);--> statement-breakpoint
CREATE INDEX `activities_tenant_date_idx` ON `activities` (`tenant_id`,`date`);--> statement-breakpoint
CREATE INDEX `evidence_tenant_idx` ON `evidence` (`tenant_id`);--> statement-breakpoint
CREATE INDEX `audit_log_tenant_at_idx` ON `audit_log` (`tenant_id`,`at`);--> statement-breakpoint

-- Semua personnel menjadi Anggota TPS 1, tanpa Admin_Tenant (Req 18.3, 18.4, 18.10, E15):
-- personnel aktif sebagai keanggotaan aktif, personnel nonaktif sebagai keanggotaan nonaktif,
-- supaya sertifikasi orang yang sudah resign tetap terlihat di TPS 1 (Req 8.8, 8.11).
-- is_admin tidak diubah: personnel is_admin otomatis Admin_Global.
INSERT OR IGNORE INTO `tenant_members` (`tenant_id`, `personnel_id`, `is_tenant_admin`, `active`, `created_at`, `updated_at`)
SELECT 'tnt_tps1', `id`, 0, CASE WHEN `active` = 1 THEN 1 ELSE 0 END, 1795737600000, 1795737600000
FROM `personnel`;
