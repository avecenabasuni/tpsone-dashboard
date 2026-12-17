-- Status funnel bersama TPS ↔ PS (shared/funnel-status.ts). Backfill dari
-- stage penutup, lalu grup `current_stage`; tanpa stage = above_funnel.
ALTER TABLE `projects` ADD `funnel_status` text DEFAULT 'above_funnel' NOT NULL;--> statement-breakpoint
UPDATE `projects` SET `funnel_status` = CASE
  WHEN EXISTS (SELECT 1 FROM `project_stages` ps WHERE ps.`project_id` = `projects`.`id` AND ps.`stage` = 'close_won') THEN 'won'
  WHEN EXISTS (SELECT 1 FROM `project_stages` ps WHERE ps.`project_id` = `projects`.`id` AND ps.`stage` = 'close_lost') THEN 'lost'
  WHEN `current_stage` IN ('presentation', 'demo_solution') THEN 'above_funnel'
  WHEN `current_stage` IN ('sizing', 'assessment', 'poc') THEN 'in_funnel'
  WHEN `current_stage` = 'tech_proposal' THEN 'commit'
  ELSE 'above_funnel'
END;
