CREATE TABLE `activity_types` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`normalized_name` text NOT NULL,
	`created_by` text,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`created_by`) REFERENCES `personnel`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `activity_types_normalized_name_unique` ON `activity_types` (`normalized_name`);--> statement-breakpoint
-- Tipe awal. Id sama dengan nilai lama `activities.type`, jadi aktivitas yang
-- sudah ada langsung menunjuk ke tipe yang benar tanpa konversi data.
-- `normalized_name` mengikuti `normalizeName` (shared/normalize.ts).
INSERT OR IGNORE INTO `activity_types` (`id`, `name`, `normalized_name`, `created_by`, `created_at`)
VALUES
  ('extra_miles', 'Extra Miles', 'extra miles', NULL, 1793923200000),
  ('out_of_scope', 'Out of Scope', 'out of scope', NULL, 1793923200000),
  ('meeting', 'Meeting', 'meeting', NULL, 1793923200000),
  ('presentation', 'Presentation', 'presentation', NULL, 1793923200000),
  ('demo', 'Demo', 'demo', NULL, 1793923200000),
  ('poc', 'POC', 'poc', NULL, 1793923200000),
  ('email', 'Email', 'email', NULL, 1793923200000),
  ('call', 'Call', 'call', NULL, 1793923200000),
  ('other', 'Lainnya', 'lainnya', NULL, 1793923200000);
