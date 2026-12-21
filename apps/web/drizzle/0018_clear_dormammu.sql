CREATE TABLE `guests` (
	`id` text PRIMARY KEY NOT NULL,
	`lesson_id` text NOT NULL,
	`name` text NOT NULL,
	`joined_at` integer NOT NULL,
	FOREIGN KEY (`lesson_id`) REFERENCES `lessons`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `guests_lesson` ON `guests` (`lesson_id`);--> statement-breakpoint
ALTER TABLE `lessons` ADD `guest_code` text;--> statement-breakpoint
CREATE UNIQUE INDEX `lessons_guest_code` ON `lessons` (`guest_code`);