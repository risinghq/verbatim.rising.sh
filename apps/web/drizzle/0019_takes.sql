CREATE TABLE `takes` (
	`id` text PRIMARY KEY NOT NULL,
	`card_id` text,
	`agenda_item_id` text,
	`expected_text` text,
	`audio_key` text NOT NULL,
	`audio_type` text NOT NULL,
	`recorded_by` text NOT NULL,
	`duration_ms` integer NOT NULL,
	`created_at` integer NOT NULL,
	`score_status` text,
	`score` real,
	`transcript` text,
	`words` text,
	`error` text,
	`scored_at` integer,
	FOREIGN KEY (`card_id`) REFERENCES `cards`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`agenda_item_id`) REFERENCES `agenda_items`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`recorded_by`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "takes_one_target" CHECK(("takes"."card_id" is null) <> ("takes"."agenda_item_id" is null))
);
--> statement-breakpoint
CREATE INDEX `takes_card` ON `takes` (`card_id`);--> statement-breakpoint
CREATE INDEX `takes_item` ON `takes` (`agenda_item_id`);