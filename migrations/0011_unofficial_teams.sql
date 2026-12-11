-- Unofficial teams rank below the official ones, among themselves. Staff and site admins who
-- joined start unofficial.
ALTER TABLE `teams` ADD `unofficial` integer DEFAULT false NOT NULL;--> statement-breakpoint
UPDATE `teams` SET `unofficial` = 1 WHERE `account_id` IN (
	SELECT s.`account_id` FROM `contest_staff` s WHERE s.`contest_id` = `teams`.`contest_id`
) OR `account_id` IN (SELECT `id` FROM `accounts` WHERE `is_admin` = 1);
