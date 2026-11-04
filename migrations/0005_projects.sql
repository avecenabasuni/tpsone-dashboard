CREATE TABLE `project_products` (
	`project_id` text NOT NULL,
	`product_id` text NOT NULL,
	PRIMARY KEY(`project_id`, `product_id`),
	FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`product_id`) REFERENCES `products`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `project_products_product_idx` ON `project_products` (`product_id`);--> statement-breakpoint
CREATE TABLE `projects` (
	`id` text PRIMARY KEY NOT NULL,
	`customer_id` text NOT NULL,
	`owner_id` text NOT NULL,
	`sales_person_id` text,
	`sales_division_id` text,
	`deal_value_idr` integer DEFAULT 0 NOT NULL,
	`bant_budget` integer DEFAULT 0 NOT NULL,
	`bant_authority` integer DEFAULT 0 NOT NULL,
	`bant_need` integer DEFAULT 0 NOT NULL,
	`bant_timeline` integer DEFAULT 0 NOT NULL,
	`priority` text,
	`poc_decision` text,
	`poc_start` text,
	`poc_end` text,
	`notes` text,
	`current_stage` text,
	`is_closed` integer DEFAULT false NOT NULL,
	`created_by` text NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`deleted_at` integer,
	FOREIGN KEY (`customer_id`) REFERENCES `customers`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`owner_id`) REFERENCES `personnel`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`sales_person_id`) REFERENCES `sales_people`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`sales_division_id`) REFERENCES `sales_divisions`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`created_by`) REFERENCES `personnel`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `projects_owner_idx` ON `projects` (`owner_id`);--> statement-breakpoint
CREATE INDEX `projects_customer_idx` ON `projects` (`customer_id`);--> statement-breakpoint
CREATE INDEX `projects_closed_deleted_idx` ON `projects` (`is_closed`,`deleted_at`);