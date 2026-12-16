-- Deal bersama: satu project bisa dipegang beberapa divisi (Tenant), masing-masing
-- dengan owner-nya sendiri. Baris divisi asal diisi dari projects yang ada dan
-- dijaga trigger supaya selalu ada dan owner-nya sama dengan projects.owner_id.
CREATE TABLE `project_divisions` (
	`project_id` text NOT NULL,
	`tenant_id` text NOT NULL,
	`owner_id` text NOT NULL,
	`joined_at` integer NOT NULL,
	`joined_by` text,
	PRIMARY KEY(`project_id`, `tenant_id`),
	FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`tenant_id`) REFERENCES `tenants`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`owner_id`) REFERENCES `personnel`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`joined_by`) REFERENCES `personnel`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `project_divisions_tenant_idx` ON `project_divisions` (`tenant_id`);--> statement-breakpoint
CREATE INDEX `project_divisions_owner_idx` ON `project_divisions` (`owner_id`);--> statement-breakpoint
INSERT OR IGNORE INTO `project_divisions` (`project_id`, `tenant_id`, `owner_id`, `joined_at`, `joined_by`)
  SELECT `id`, `tenant_id`, `owner_id`, `created_at`, `created_by` FROM `projects` WHERE `tenant_id` IS NOT NULL;--> statement-breakpoint
CREATE TRIGGER `project_divisions_origin_insert` AFTER INSERT ON `projects`
WHEN NEW.`tenant_id` IS NOT NULL
BEGIN
  INSERT OR IGNORE INTO `project_divisions` (`project_id`, `tenant_id`, `owner_id`, `joined_at`, `joined_by`)
    VALUES (NEW.`id`, NEW.`tenant_id`, NEW.`owner_id`, NEW.`created_at`, NEW.`created_by`);
END;--> statement-breakpoint
CREATE TRIGGER `project_divisions_origin_owner` AFTER UPDATE OF `owner_id` ON `projects`
WHEN NEW.`owner_id` IS NOT OLD.`owner_id`
BEGIN
  UPDATE `project_divisions` SET `owner_id` = NEW.`owner_id`
    WHERE `project_id` = NEW.`id` AND `tenant_id` = NEW.`tenant_id`;
END;
