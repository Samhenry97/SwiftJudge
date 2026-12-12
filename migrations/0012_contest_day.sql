-- Step 9: balloons, printed problemsets and the reveal.
ALTER TABLE `contests` ADD `reveal` text;--> statement-breakpoint
CREATE TABLE `balloons` (
	`id` text PRIMARY KEY NOT NULL,
	`contest_id` text NOT NULL,
	`team_id` text NOT NULL,
	`problem_id` text NOT NULL,
	`first_solve` integer DEFAULT false NOT NULL,
	`claimed_by` text,
	`claimed_by_name` text,
	`claimed_at` integer,
	`delivered_at` integer,
	`revoked_at` integer,
	`returned_at` integer,
	`created_at` integer DEFAULT (cast(unixepoch('subsec') * 1000 as integer)) NOT NULL,
	FOREIGN KEY (`contest_id`) REFERENCES `contests`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`team_id`) REFERENCES `teams`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`problem_id`) REFERENCES `problems`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `balloons_cell` ON `balloons` (`contest_id`,`team_id`,`problem_id`);--> statement-breakpoint
CREATE INDEX `balloons_contest` ON `balloons` (`contest_id`,`created_at`);--> statement-breakpoint
CREATE TABLE `problemset_locks` (
	`id` text PRIMARY KEY NOT NULL,
	`contest_id` text NOT NULL,
	`division_id` text,
	`pdf_key` text NOT NULL,
	`pdf_size` integer NOT NULL,
	`versions` text NOT NULL,
	`locked_by` text NOT NULL,
	`locked_by_name` text NOT NULL,
	`locked_at` integer DEFAULT (cast(unixepoch('subsec') * 1000 as integer)) NOT NULL,
	FOREIGN KEY (`contest_id`) REFERENCES `contests`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`division_id`) REFERENCES `divisions`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `problemset_locks_contest` ON `problemset_locks` (`contest_id`,`division_id`,`locked_at`);
