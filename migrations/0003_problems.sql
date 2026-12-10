CREATE TABLE `contest_problems` (
	`contest_id` text NOT NULL,
	`problem_id` text NOT NULL,
	`version` integer NOT NULL,
	`letter` text NOT NULL,
	`color` text,
	`divisions` text,
	`added_at` integer DEFAULT (cast(unixepoch('subsec') * 1000 as integer)) NOT NULL,
	PRIMARY KEY(`contest_id`, `problem_id`),
	FOREIGN KEY (`contest_id`) REFERENCES `contests`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`problem_id`) REFERENCES `problems`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `contest_problems_letter` ON `contest_problems` (`contest_id`,`letter`);--> statement-breakpoint
CREATE INDEX `contest_problems_problem` ON `contest_problems` (`problem_id`);--> statement-breakpoint
CREATE TABLE `languages` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`version` text DEFAULT '' NOT NULL,
	`source_name` text NOT NULL,
	`extensions` text NOT NULL,
	`compile_cmd` text,
	`run_cmd` text NOT NULL,
	`time_factor` real DEFAULT 1 NOT NULL,
	`memory_factor` real DEFAULT 1 NOT NULL,
	`max_processes` integer DEFAULT 1 NOT NULL,
	`editor_mode` text NOT NULL,
	`notes` text DEFAULT '' NOT NULL,
	`enabled` integer DEFAULT true NOT NULL,
	`ord` integer DEFAULT 0 NOT NULL,
	`created_at` integer DEFAULT (cast(unixepoch('subsec') * 1000 as integer)) NOT NULL
);
--> statement-breakpoint
CREATE TABLE `problem_files` (
	`problem_id` text NOT NULL,
	`version` integer NOT NULL,
	`name` text NOT NULL,
	`kind` text NOT NULL,
	`hash` text NOT NULL,
	`size` integer NOT NULL,
	`content_type` text NOT NULL,
	PRIMARY KEY(`problem_id`, `version`, `name`),
	FOREIGN KEY (`problem_id`) REFERENCES `problems`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE TABLE `problem_tags` (
	`problem_id` text NOT NULL,
	`tag_id` text NOT NULL,
	PRIMARY KEY(`problem_id`, `tag_id`),
	FOREIGN KEY (`problem_id`) REFERENCES `problems`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`tag_id`) REFERENCES `tags`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `problem_tags_tag` ON `problem_tags` (`tag_id`);--> statement-breakpoint
CREATE TABLE `problem_tests` (
	`problem_id` text NOT NULL,
	`version` integer NOT NULL,
	`ord` integer NOT NULL,
	`name` text NOT NULL,
	`is_sample` integer DEFAULT false NOT NULL,
	`input_hash` text NOT NULL,
	`answer_hash` text NOT NULL,
	`input_size` integer NOT NULL,
	`answer_size` integer NOT NULL,
	PRIMARY KEY(`problem_id`, `version`, `ord`),
	FOREIGN KEY (`problem_id`) REFERENCES `problems`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE TABLE `problem_versions` (
	`problem_id` text NOT NULL,
	`version` integer NOT NULL,
	`title` text NOT NULL,
	`statement_md` text DEFAULT '' NOT NULL,
	`kind` text DEFAULT 'standard' NOT NULL,
	`settings` text DEFAULT '{}' NOT NULL,
	`programs` text DEFAULT '{}' NOT NULL,
	`created_by` text NOT NULL,
	`created_at` integer DEFAULT (cast(unixepoch('subsec') * 1000 as integer)) NOT NULL,
	`updated_at` integer,
	`frozen_at` integer,
	PRIMARY KEY(`problem_id`, `version`),
	FOREIGN KEY (`problem_id`) REFERENCES `problems`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE TABLE `problems` (
	`id` text PRIMARY KEY NOT NULL,
	`slug` text NOT NULL,
	`visibility` text DEFAULT 'contest' NOT NULL,
	`created_by` text NOT NULL,
	`current_version` integer DEFAULT 1 NOT NULL,
	`difficulty` integer,
	`archive_version` integer,
	`archived_at` integer,
	`created_at` integer DEFAULT (cast(unixepoch('subsec') * 1000 as integer)) NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `problems_slug` ON `problems` (`slug`);--> statement-breakpoint
CREATE INDEX `problems_visibility` ON `problems` (`visibility`);--> statement-breakpoint
CREATE TABLE `tags` (
	`id` text PRIMARY KEY NOT NULL,
	`slug` text NOT NULL,
	`name` text NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `tags_slug` ON `tags` (`slug`);--> statement-breakpoint
-- Starting languages (PLAN.md section 4.2). Versions are filled in once the judge image pins its toolchains.
INSERT INTO `languages` (`id`, `name`, `source_name`, `extensions`, `compile_cmd`, `run_cmd`, `time_factor`, `memory_factor`, `max_processes`, `editor_mode`, `notes`, `ord`) VALUES
('c', 'C', 'main.c', '["c"]', '["gcc","-O2","-std=gnu17","-o","main","main.c","-lm"]', '["./main"]', 1, 1, 1, 'c', '', 1),
('cpp', 'C++', 'main.cpp', '["cpp","cc","cxx"]', '["g++","-O2","-std=gnu++20","-o","main","main.cpp"]', '["./main"]', 1, 1, 1, 'cpp', '', 2),
('java', 'Java', 'Main.java', '["java"]', '["javac","-encoding","UTF-8","Main.java"]', '["java","-Xss64m","-Xmx{memory_mb}m","-XX:+UseSerialGC","Main"]', 1.5, 2, 64, 'java', 'Name your public class Main.', 3),
('python3', 'Python 3', 'main.py', '["py"]', '["python3","-m","py_compile","main.py"]', '["python3","main.py"]', 1, 1, 8, 'python', '', 4),
('csharp', 'C#', 'main.cs', '["cs"]', '["mcs","-optimize+","-out:main.exe","main.cs"]', '["mono","main.exe"]', 1.5, 2, 64, 'csharp', '', 5),
('ruby', 'Ruby', 'main.rb', '["rb"]', '["ruby","-c","main.rb"]', '["ruby","main.rb"]', 1, 1, 8, 'ruby', '', 6),
('vb', 'Visual Basic', 'main.vb', '["vb"]', '["vbnc","-optimize+","-out:main.exe","main.vb"]', '["mono","main.exe"]', 1.5, 2, 64, 'vb', '', 7),
('kotlin', 'Kotlin', 'Main.kt', '["kt"]', '["kotlinc","Main.kt","-include-runtime","-d","main.jar"]', '["java","-Xss64m","-Xmx{memory_mb}m","-XX:+UseSerialGC","-jar","main.jar"]', 1.5, 2, 64, 'kotlin', '', 8);
