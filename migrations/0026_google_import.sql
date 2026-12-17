CREATE TABLE `import_batches` (
	`id` text PRIMARY KEY NOT NULL,
	`personnel_id` text NOT NULL,
	`from_date` text NOT NULL,
	`to_date` text NOT NULL,
	`sources` text NOT NULL,
	`item_count` integer DEFAULT 0 NOT NULL,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`personnel_id`) REFERENCES `personnel`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `import_batches_personnel_idx` ON `import_batches` (`personnel_id`);--> statement-breakpoint
CREATE TABLE `import_candidates` (
	`id` text PRIMARY KEY NOT NULL,
	`batch_id` text NOT NULL,
	`personnel_id` text NOT NULL,
	`source_kind` text NOT NULL,
	`source_id` text NOT NULL,
	`source_title` text NOT NULL,
	`source_date` text NOT NULL,
	`source_from` text,
	`source_link` text,
	`target` text NOT NULL,
	`confidence` integer DEFAULT 0 NOT NULL,
	`fields_json` text NOT NULL,
	`match_kind` text,
	`match_id` text,
	`match_label` text,
	`status` text DEFAULT 'pending' NOT NULL,
	`result_id` text,
	`error` text,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`batch_id`) REFERENCES `import_batches`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`personnel_id`) REFERENCES `personnel`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `import_candidates_source_uq` ON `import_candidates` (`personnel_id`,`source_kind`,`source_id`);--> statement-breakpoint
CREATE INDEX `import_candidates_batch_idx` ON `import_candidates` (`batch_id`);--> statement-breakpoint
CREATE TABLE `import_ignores` (
	`id` text PRIMARY KEY NOT NULL,
	`personnel_id` text NOT NULL,
	`kind` text NOT NULL,
	`value` text NOT NULL,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`personnel_id`) REFERENCES `personnel`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `import_ignores_uq` ON `import_ignores` (`personnel_id`,`kind`,`value`);