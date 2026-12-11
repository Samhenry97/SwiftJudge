CREATE TABLE `problem_solutions` (
	`id` text PRIMARY KEY NOT NULL,
	`problem_id` text NOT NULL,
	`name` text NOT NULL,
	`language_id` text NOT NULL,
	`expected` text NOT NULL,
	`source_hash` text NOT NULL,
	`source_size` integer NOT NULL,
	`created_by` text NOT NULL,
	`created_at` integer DEFAULT (cast(unixepoch('subsec') * 1000 as integer)) NOT NULL,
	FOREIGN KEY (`problem_id`) REFERENCES `problems`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `problem_solutions_name` ON `problem_solutions` (`problem_id`,`name`);