CREATE TABLE `project_stages` (
	`id` text PRIMARY KEY NOT NULL,
	`project_id` text NOT NULL,
	`stage` text NOT NULL,
	`date` text NOT NULL,
	`created_by` text NOT NULL,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`created_by`) REFERENCES `personnel`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `project_stages_project_stage_uq` ON `project_stages` (`project_id`,`stage`);--> statement-breakpoint
CREATE INDEX `project_stages_project_idx` ON `project_stages` (`project_id`);--> statement-breakpoint
CREATE INDEX `project_stages_stage_date_idx` ON `project_stages` (`stage`,`date`);