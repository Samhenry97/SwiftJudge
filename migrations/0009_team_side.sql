CREATE TABLE `announcements` (
	`id` text PRIMARY KEY NOT NULL,
	`contest_id` text NOT NULL,
	`body` text NOT NULL,
	`by_account_id` text,
	`by_login_id` text,
	`at` integer DEFAULT (cast(unixepoch('subsec') * 1000 as integer)) NOT NULL,
	FOREIGN KEY (`contest_id`) REFERENCES `contests`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`by_account_id`) REFERENCES `accounts`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`by_login_id`) REFERENCES `contest_logins`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `announcements_contest` ON `announcements` (`contest_id`,`at`);--> statement-breakpoint
CREATE TABLE `clarifications` (
	`id` text PRIMARY KEY NOT NULL,
	`contest_id` text NOT NULL,
	`team_id` text NOT NULL,
	`problem_id` text,
	`question` text NOT NULL,
	`answer` text,
	`public` integer DEFAULT false NOT NULL,
	`answered_by_account_id` text,
	`answered_by_login_id` text,
	`answered_at` integer,
	`created_at` integer DEFAULT (cast(unixepoch('subsec') * 1000 as integer)) NOT NULL,
	FOREIGN KEY (`contest_id`) REFERENCES `contests`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`team_id`) REFERENCES `teams`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`problem_id`) REFERENCES `problems`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`answered_by_account_id`) REFERENCES `accounts`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`answered_by_login_id`) REFERENCES `contest_logins`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `clarifications_contest` ON `clarifications` (`contest_id`,`created_at`);--> statement-breakpoint
CREATE INDEX `clarifications_team` ON `clarifications` (`team_id`,`created_at`);