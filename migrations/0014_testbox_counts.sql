-- Test box queries keep the start of their input and output in the row instead of R2, and
-- query counts get their own table so old queries can be trimmed.
ALTER TABLE `testbox_queries` ADD `input` text;--> statement-breakpoint
ALTER TABLE `testbox_queries` ADD `output` text;--> statement-breakpoint
CREATE TABLE `testbox_counts` (
	`asker` text NOT NULL,
	`problem_id` text NOT NULL,
	`count` integer DEFAULT 0 NOT NULL,
	PRIMARY KEY(`asker`, `problem_id`),
	FOREIGN KEY (`problem_id`) REFERENCES `problems`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
INSERT INTO `testbox_counts` (`asker`, `problem_id`, `count`)
SELECT CASE WHEN `team_id` IS NOT NULL THEN 'team:' || `team_id` ELSE 'account:' || `account_id` END,
	`problem_id`, count(*)
FROM `testbox_queries`
WHERE `team_id` IS NOT NULL OR `account_id` IS NOT NULL
GROUP BY 1, 2;
