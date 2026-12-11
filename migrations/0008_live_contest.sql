CREATE TABLE `contest_pauses` (
	`id` text PRIMARY KEY NOT NULL,
	`contest_id` text NOT NULL,
	`paused_at` integer NOT NULL,
	`resumed_at` integer,
	FOREIGN KEY (`contest_id`) REFERENCES `contests`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `contest_pauses_contest` ON `contest_pauses` (`contest_id`,`paused_at`);--> statement-breakpoint
ALTER TABLE `contests` ADD `unfrozen_at` integer;--> statement-breakpoint
ALTER TABLE `contests` ADD `names_shown_at` integer;