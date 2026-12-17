ALTER TABLE `projects` ADD `dropped_on` text;--> statement-breakpoint
ALTER TABLE `projects` ADD `deal_type` text;--> statement-breakpoint
ALTER TABLE `projects` ADD `target_close_month` text;--> statement-breakpoint
ALTER TABLE `projects` ADD `distributor` text;--> statement-breakpoint
ALTER TABLE `projects` ADD `deal_reg` text;--> statement-breakpoint
-- Project yang sudah Dropped sebelum kolom ini ada: tanggal perubahan terakhir
-- adalah perkiraan terbaik kapan deal di-drop.
UPDATE `projects` SET `dropped_on` = date(`updated_at` / 1000, 'unixepoch', '+7 hours') WHERE `funnel_status` = 'dropped';
