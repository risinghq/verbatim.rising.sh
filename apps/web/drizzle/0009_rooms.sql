CREATE TABLE `lesson_tracks` (
	`id` text PRIMARY KEY NOT NULL,
	`lesson_id` text NOT NULL,
	`speaker_id` text,
	`audio_key` text NOT NULL,
	`offset_ms` integer NOT NULL,
	FOREIGN KEY (`lesson_id`) REFERENCES `lessons`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `lesson_tracks_lesson` ON `lesson_tracks` (`lesson_id`);--> statement-breakpoint
ALTER TABLE `lessons` ADD `meeting_id` text;--> statement-breakpoint
ALTER TABLE `lessons` ADD `recording_id` text;