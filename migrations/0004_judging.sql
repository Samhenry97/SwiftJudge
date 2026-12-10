CREATE TABLE `rejudge_items` (
	`rejudge_id` text NOT NULL,
	`submission_id` text NOT NULL,
	`version` integer NOT NULL,
	`state` text DEFAULT 'queued' NOT NULL,
	`lease_token` text,
	`lease_expires_at` integer,
	`attempts` integer DEFAULT 0 NOT NULL,
	`old_verdict` text,
	`new_verdict` text,
	`result` text,
	`applied_at` integer,
	PRIMARY KEY(`rejudge_id`, `submission_id`),
	FOREIGN KEY (`rejudge_id`) REFERENCES `rejudges`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`submission_id`) REFERENCES `submissions`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `rejudge_items_state` ON `rejudge_items` (`rejudge_id`,`state`);--> statement-breakpoint
CREATE INDEX `rejudge_items_submission` ON `rejudge_items` (`submission_id`);--> statement-breakpoint
CREATE TABLE `rejudges` (
	`id` text PRIMARY KEY NOT NULL,
	`contest_id` text NOT NULL,
	`scope` text NOT NULL,
	`problem_id` text,
	`submission_id` text,
	`preview` integer DEFAULT false NOT NULL,
	`state` text DEFAULT 'running' NOT NULL,
	`total` integer DEFAULT 0 NOT NULL,
	`done` integer DEFAULT 0 NOT NULL,
	`created_by` text NOT NULL,
	`created_by_name` text NOT NULL,
	`created_at` integer DEFAULT (cast(unixepoch('subsec') * 1000 as integer)) NOT NULL,
	`finished_at` integer,
	FOREIGN KEY (`contest_id`) REFERENCES `contests`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`problem_id`) REFERENCES `problems`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`submission_id`) REFERENCES `submissions`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `rejudges_contest` ON `rejudges` (`contest_id`,`created_at`);--> statement-breakpoint
CREATE TABLE `submissions` (
	`id` text PRIMARY KEY NOT NULL,
	`contest_id` text,
	`team_id` text,
	`account_id` text,
	`problem_id` text NOT NULL,
	`version` integer NOT NULL,
	`language_id` text NOT NULL,
	`source_hash` text NOT NULL,
	`source_size` integer NOT NULL,
	`contest_time_ms` integer,
	`after_contest` integer DEFAULT false NOT NULL,
	`state` text DEFAULT 'queued' NOT NULL,
	`verdict` text,
	`published` integer DEFAULT false NOT NULL,
	`time_ms` integer,
	`memory_kb` integer,
	`compile_output` text,
	`judge_message` text,
	`note` text,
	`lease_token` text,
	`lease_expires_at` integer,
	`attempts` integer DEFAULT 0 NOT NULL,
	`claimed_by` text,
	`claimed_by_name` text,
	`claim_expires_at` integer,
	`row_version` integer DEFAULT 0 NOT NULL,
	`created_at` integer DEFAULT (cast(unixepoch('subsec') * 1000 as integer)) NOT NULL,
	`judged_at` integer,
	FOREIGN KEY (`contest_id`) REFERENCES `contests`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`team_id`) REFERENCES `teams`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`account_id`) REFERENCES `accounts`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`problem_id`) REFERENCES `problems`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`language_id`) REFERENCES `languages`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `submissions_contest` ON `submissions` (`contest_id`,`created_at`);--> statement-breakpoint
CREATE INDEX `submissions_contest_state` ON `submissions` (`contest_id`,`state`);--> statement-breakpoint
CREATE INDEX `submissions_team` ON `submissions` (`team_id`,`created_at`);--> statement-breakpoint
CREATE INDEX `submissions_account` ON `submissions` (`account_id`,`created_at`);--> statement-breakpoint
CREATE INDEX `submissions_problem` ON `submissions` (`problem_id`,`version`);--> statement-breakpoint
CREATE TABLE `test_results` (
	`submission_id` text NOT NULL,
	`ord` integer NOT NULL,
	`verdict` text NOT NULL,
	`time_ms` integer NOT NULL,
	`wall_ms` integer DEFAULT 0 NOT NULL,
	`memory_kb` integer NOT NULL,
	`exit_code` integer,
	`signal` integer,
	`slower_time_ms` integer,
	`skipped` integer DEFAULT false NOT NULL,
	`message` text,
	`stderr` text,
	`output_key` text,
	`output_bytes` integer DEFAULT 0 NOT NULL,
	`output_truncated` integer DEFAULT false NOT NULL,
	PRIMARY KEY(`submission_id`, `ord`),
	FOREIGN KEY (`submission_id`) REFERENCES `submissions`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE TABLE `verdict_changes` (
	`id` text PRIMARY KEY NOT NULL,
	`submission_id` text NOT NULL,
	`contest_id` text NOT NULL,
	`from_verdict` text,
	`to_verdict` text NOT NULL,
	`from_published` integer,
	`to_published` integer NOT NULL,
	`reason` text NOT NULL,
	`by_account_id` text,
	`by_login_id` text,
	`rejudge_id` text,
	`note` text,
	`at` integer DEFAULT (cast(unixepoch('subsec') * 1000 as integer)) NOT NULL,
	FOREIGN KEY (`submission_id`) REFERENCES `submissions`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`contest_id`) REFERENCES `contests`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`by_account_id`) REFERENCES `accounts`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`by_login_id`) REFERENCES `contest_logins`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `verdict_changes_submission` ON `verdict_changes` (`submission_id`,`at`);--> statement-breakpoint
CREATE INDEX `verdict_changes_contest` ON `verdict_changes` (`contest_id`,`at`);--> statement-breakpoint
-- Commands and versions from the judge image (judge/Dockerfile, judge/bin/sj-versions).
UPDATE `languages` SET `version` = 'GCC 14.2.0' WHERE `id` IN ('c', 'cpp');--> statement-breakpoint
UPDATE `languages` SET `version` = 'OpenJDK 21.0.13', `run_cmd` = '["java","-Xss64m","-Xmx{memory_mb}m","-XX:+UseSerialGC","-XX:-UsePerfData","Main"]' WHERE `id` = 'java';--> statement-breakpoint
UPDATE `languages` SET `version` = 'Python 3.13.5' WHERE `id` = 'python3';--> statement-breakpoint
UPDATE `languages` SET `version` = '.NET 10.0.16', `compile_cmd` = '["sj-csc","main.cs"]', `run_cmd` = '["dotnet","main.dll"]' WHERE `id` = 'csharp';--> statement-breakpoint
UPDATE `languages` SET `version` = 'Ruby 3.3.14' WHERE `id` = 'ruby';--> statement-breakpoint
UPDATE `languages` SET `version` = '.NET 10.0.16', `compile_cmd` = '["sj-vbc","main.vb"]', `run_cmd` = '["dotnet","main.dll"]' WHERE `id` = 'vb';--> statement-breakpoint
UPDATE `languages` SET `version` = 'Kotlin 2.5.0 on OpenJDK 21.0.13', `run_cmd` = '["java","-Xss64m","-Xmx{memory_mb}m","-XX:+UseSerialGC","-XX:-UsePerfData","-jar","main.jar"]' WHERE `id` = 'kotlin';
