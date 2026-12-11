CREATE TABLE `testbox_queries` (
	`id` text PRIMARY KEY NOT NULL,
	`contest_id` text,
	`team_id` text,
	`account_id` text,
	`problem_id` text NOT NULL,
	`version` integer NOT NULL,
	`input_bytes` integer NOT NULL,
	`output_bytes` integer NOT NULL,
	`verdict` text DEFAULT '' NOT NULL,
	`time_ms` integer DEFAULT 0 NOT NULL,
	`contest_time_ms` integer,
	`created_at` integer DEFAULT (cast(unixepoch('subsec') * 1000 as integer)) NOT NULL,
	FOREIGN KEY (`contest_id`) REFERENCES `contests`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`team_id`) REFERENCES `teams`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`account_id`) REFERENCES `accounts`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`problem_id`) REFERENCES `problems`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `testbox_queries_team` ON `testbox_queries` (`contest_id`,`team_id`,`problem_id`);--> statement-breakpoint
CREATE INDEX `testbox_queries_account` ON `testbox_queries` (`account_id`,`problem_id`);--> statement-breakpoint
ALTER TABLE `accounts` ADD `show_tags` integer DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE `problem_tests` ADD `interaction_hash` text;