CREATE TABLE `activities` (
	`id` text PRIMARY KEY NOT NULL,
	`personnel_id` text NOT NULL,
	`project_id` text,
	`type` text NOT NULL,
	`date` text NOT NULL,
	`summary` text NOT NULL,
	`source` text NOT NULL,
	`created_by` text NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`personnel_id`) REFERENCES `personnel`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`created_by`) REFERENCES `personnel`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `activities_personnel_date_idx` ON `activities` (`personnel_id`,`date`);--> statement-breakpoint
CREATE INDEX `activities_project_date_idx` ON `activities` (`project_id`,`date`);--> statement-breakpoint
CREATE TABLE `evidence` (
	`id` text PRIMARY KEY NOT NULL,
	`activity_id` text,
	`project_id` text,
	`kind` text NOT NULL,
	`gmail_message_id_header` text,
	`gmail_id` text,
	`event_id` text,
	`calendar_id` text,
	`url` text,
	`from_addr` text,
	`subject` text,
	`occurred_at` integer,
	`snippet` text,
	`source_mailbox` text,
	`created_by` text NOT NULL,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`activity_id`) REFERENCES `activities`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`created_by`) REFERENCES `personnel`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `evidence_activity_idx` ON `evidence` (`activity_id`);--> statement-breakpoint
CREATE INDEX `evidence_project_idx` ON `evidence` (`project_id`);