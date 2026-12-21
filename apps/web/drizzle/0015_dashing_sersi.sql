CREATE TABLE `turns` (
	`id` text PRIMARY KEY NOT NULL,
	`lesson_id` text NOT NULL,
	`agenda_item_id` text NOT NULL,
	`started_by` text NOT NULL,
	`started_at` integer NOT NULL,
	`ended_at` integer,
	FOREIGN KEY (`lesson_id`) REFERENCES `lessons`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`agenda_item_id`) REFERENCES `agenda_items`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`started_by`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `turns_lesson` ON `turns` (`lesson_id`,`started_at`);--> statement-breakpoint
CREATE UNIQUE INDEX `turns_one_open` ON `turns` (`lesson_id`) WHERE "turns"."ended_at" is null;--> statement-breakpoint
ALTER TABLE `agenda_items` ADD `question_id` text;