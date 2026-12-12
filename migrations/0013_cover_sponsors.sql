-- Problemset cover options and contest sponsors.
ALTER TABLE `contests` ADD `cover` text;--> statement-breakpoint
ALTER TABLE `problemset_locks` ADD `cover_hash` text;--> statement-breakpoint
CREATE TABLE `sponsors` (
	`id` text PRIMARY KEY NOT NULL,
	`contest_id` text NOT NULL,
	`name` text NOT NULL,
	`url` text,
	`logo_key` text NOT NULL,
	`large` integer DEFAULT false NOT NULL,
	`position` integer NOT NULL,
	`created_at` integer DEFAULT (cast(unixepoch('subsec') * 1000 as integer)) NOT NULL,
	FOREIGN KEY (`contest_id`) REFERENCES `contests`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `sponsors_contest` ON `sponsors` (`contest_id`,`position`);
