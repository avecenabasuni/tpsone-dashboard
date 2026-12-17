CREATE TABLE `saved_views` (
	`id` text PRIMARY KEY NOT NULL,
	`personnel_id` text NOT NULL,
	`page` text NOT NULL,
	`name` text NOT NULL,
	`state_json` text NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`personnel_id`) REFERENCES `personnel`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `saved_views_owner_page_name_uq` ON `saved_views` (`personnel_id`,`page`,`name`);