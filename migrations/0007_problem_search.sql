-- Full-text search over the practice archive (PLAN.md section 6.2). Drizzle can't describe FTS5
-- tables, so this one is hand-written and filled by src/lib/server/archive.ts whenever a problem
-- is published, unpublished or moves to a new archive version. Only archived problems are here.
CREATE VIRTUAL TABLE `problem_search` USING fts5(
	`problem_id` UNINDEXED,
	`title`,
	`body`,
	tokenize = 'porter unicode61 remove_diacritics 2'
);
