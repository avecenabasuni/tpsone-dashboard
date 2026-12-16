-- RBAC hierarki: role staff/spv/manager/gm/admin dan atasan langsung.
-- Akun dengan flag is_admin menjadi role `admin` (tidak terlihat oleh non-admin);
-- `is_admin` tetap ada sebagai cerminan role tersebut.
ALTER TABLE `personnel` ADD `supervisor_id` text REFERENCES personnel(id);--> statement-breakpoint
CREATE INDEX `personnel_supervisor_idx` ON `personnel` (`supervisor_id`);--> statement-breakpoint
UPDATE `personnel` SET `role` = 'admin' WHERE `is_admin` = 1;
