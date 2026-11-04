CREATE TABLE `certifications` (
	`id` text PRIMARY KEY NOT NULL,
	`personnel_id` text NOT NULL,
	`issuer` text NOT NULL,
	`product_id` text,
	`name` text NOT NULL,
	`kind` text NOT NULL,
	`status` text NOT NULL,
	`date` text NOT NULL,
	`expiry` text,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`personnel_id`) REFERENCES `personnel`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`product_id`) REFERENCES `products`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `certifications_personnel_idx` ON `certifications` (`personnel_id`);--> statement-breakpoint
CREATE INDEX `certifications_expiry_idx` ON `certifications` (`expiry`);