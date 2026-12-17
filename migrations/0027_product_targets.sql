CREATE TABLE `product_targets` (
	`id` text PRIMARY KEY NOT NULL,
	`product_key` text NOT NULL,
	`product_name` text NOT NULL,
	`year` integer NOT NULL,
	`currency` text NOT NULL,
	`q1` integer DEFAULT 0 NOT NULL,
	`q2` integer DEFAULT 0 NOT NULL,
	`q3` integer DEFAULT 0 NOT NULL,
	`q4` integer DEFAULT 0 NOT NULL,
	`updated_at` integer NOT NULL,
	`updated_by` text,
	FOREIGN KEY (`updated_by`) REFERENCES `personnel`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `product_targets_key_year_currency_uq` ON `product_targets` (`product_key`,`year`,`currency`);--> statement-breakpoint
CREATE INDEX `product_targets_year_idx` ON `product_targets` (`year`);