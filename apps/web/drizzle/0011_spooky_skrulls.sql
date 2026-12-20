ALTER TABLE `users` ADD `room_notice_at` integer;--> statement-breakpoint
ALTER TABLE `users` DROP COLUMN `recording_consent`;--> statement-breakpoint
ALTER TABLE `lessons` DROP COLUMN `consent_tutor`;--> statement-breakpoint
ALTER TABLE `lessons` DROP COLUMN `consent_student`;