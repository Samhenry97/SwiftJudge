/**
 * D1 schema (PLAN.md section 15). IDs are ULIDs, times are UTC milliseconds.
 *
 * Step 2 has the tables for accounts, logins, sessions, contests, staff, teams and the activity
 * log. Step 3 adds languages and problems. Judging and the rest arrive with the build steps that
 * use them.
 */
import { sql } from 'drizzle-orm';
import type { Cover } from '../../cover.ts';
import {
	index,
	integer,
	primaryKey,
	sqliteTable,
	text,
	real,
	uniqueIndex
} from 'drizzle-orm/sqlite-core';

const now = () =>
	integer()
		.notNull()
		.default(sql`(cast(unixepoch('subsec') * 1000 as integer))`);

export const CONTEST_ROLES = ['contest_admin', 'judge', 'runner', 'team'] as const;
export type ContestRole = (typeof CONTEST_ROLES)[number];
export const STAFF_ROLES = ['contest_admin', 'judge', 'runner'] as const;
export type StaffRole = (typeof STAFF_ROLES)[number];

export const accounts = sqliteTable(
	'accounts',
	{
		id: text().primaryKey(),
		/** Lowercase, unique across the site. */
		username: text().notNull(),
		displayName: text().notNull(),
		/** Lowercase. Null for a GitHub account with no email we could read. */
		email: text(),
		emailVerifiedAt: integer(),
		passwordHash: text(),
		isAdmin: integer({ mode: 'boolean' }).notNull().default(false),
		/** R2 key of the profile picture. */
		avatarKey: text(),
		/**
		 * Where the picture came from. Google or GitHub pictures refresh when you sign in with that
		 * provider. "upload" is your own file and "none" means you removed it, and sign-ins leave
		 * both alone. Null until the first picture, when the first provider you sign in with sets it.
		 */
		avatarProvider: text({ enum: ['google', 'github', 'upload', 'none'] }),
		/** Show problem tags in the practice archive. Off so nobody gets a solution spoiled. */
		showTags: integer({ mode: 'boolean' }).notNull().default(false),
		createdAt: now()
	},
	(t) => [
		uniqueIndex('accounts_username').on(t.username),
		uniqueIndex('accounts_email').on(t.email)
	]
);

export const accountIdentities = sqliteTable(
	'account_identities',
	{
		accountId: text()
			.notNull()
			.references(() => accounts.id),
		provider: text({ enum: ['google', 'github'] }).notNull(),
		providerUserId: text().notNull(),
		/** The provider's profile picture URL from the last sign-in, so you can switch back to it. */
		picture: text(),
		createdAt: now()
	},
	(t) => [
		primaryKey({ columns: [t.provider, t.providerUserId] }),
		index('account_identities_account').on(t.accountId)
	]
);

export const contests = sqliteTable(
	'contests',
	{
		id: text().primaryKey(),
		slug: text().notNull(),
		name: text().notNull(),
		visibility: text({ enum: ['open', 'private'] }).notNull(),
		/** Null for a permanent open contest. */
		startsAt: integer(),
		durationMs: integer(),
		freezeAtMs: integer(),
		settings: text({ mode: 'json' }).notNull().default({}),
		audienceToken: text().notNull(),
		/** When an admin unfroze the public board (PLAN.md section 9.2). */
		unfrozenAt: integer(),
		/** When an admin showed real names on a masked board (section 9.4). */
		namesShownAt: integer(),
		/**
		 * The reveal in progress (section 9.2): the cells shown so far, as `teamId/problemId`, and the
		 * last one, which the board highlights. Null when no reveal is running.
		 */
		reveal: text({ mode: 'json' }).$type<{ cells: string[]; last: string | null }>(),
		/** Problemset cover options (PLAN.md section 12). Null means the defaults. */
		cover: text({ mode: 'json' }).$type<Partial<Cover>>(),
		/** Contest logins stop working once a contest is closed. */
		state: text({ enum: ['setup', 'ready', 'closed'] })
			.notNull()
			.default('setup'),
		createdBy: text().notNull(),
		createdAt: now()
	},
	(t) => [uniqueIndex('contests_slug').on(t.slug)]
);

/** Clock pauses (PLAN.md section 10). An open pause has no `resumedAt`. */
export const contestPauses = sqliteTable(
	'contest_pauses',
	{
		id: text().primaryKey(),
		contestId: text()
			.notNull()
			.references(() => contests.id),
		pausedAt: integer().notNull(),
		resumedAt: integer()
	},
	(t) => [index('contest_pauses_contest').on(t.contestId, t.pausedAt)]
);

export const contestLogins = sqliteTable(
	'contest_logins',
	{
		id: text().primaryKey(),
		contestId: text()
			.notNull()
			.references(() => contests.id),
		role: text({ enum: CONTEST_ROLES }).notNull(),
		/** Lowercase, unique within the contest. */
		username: text().notNull(),
		passwordHash: text().notNull(),
		/** Account or contest login ID. */
		createdBy: text().notNull(),
		createdAt: now(),
		disabledAt: integer()
	},
	(t) => [uniqueIndex('contest_logins_username').on(t.contestId, t.username)]
);

export const contestStaff = sqliteTable(
	'contest_staff',
	{
		id: text().primaryKey(),
		contestId: text()
			.notNull()
			.references(() => contests.id),
		/** Set once someone signs in with a site account whose confirmed email matches. */
		accountId: text().references(() => accounts.id),
		/** Lowercase. Kept after the invite is claimed so the list still shows it. */
		invitedEmail: text(),
		role: text({ enum: STAFF_ROLES }).notNull(),
		addedBy: text().notNull(),
		createdAt: now()
	},
	(t) => [
		uniqueIndex('contest_staff_account').on(t.contestId, t.accountId),
		uniqueIndex('contest_staff_email').on(t.contestId, t.invitedEmail),
		index('contest_staff_by_email').on(t.invitedEmail)
	]
);

export const divisions = sqliteTable(
	'divisions',
	{
		id: text().primaryKey(),
		contestId: text()
			.notNull()
			.references(() => contests.id),
		name: text().notNull(),
		aliasPrefix: text(),
		audienceToken: text().notNull()
	},
	(t) => [index('divisions_contest').on(t.contestId)]
);

export const teams = sqliteTable(
	'teams',
	{
		id: text().primaryKey(),
		contestId: text()
			.notNull()
			.references(() => contests.id),
		divisionId: text().references(() => divisions.id),
		/** Open contests: the site account that joined. */
		accountId: text().references(() => accounts.id),
		/** Private contests: the team's contest login. */
		contestLoginId: text().references(() => contestLogins.id),
		name: text().notNull(),
		affiliation: text(),
		alias: text(),
		seat: text(),
		extensionMs: integer().notNull().default(0),
		/** Ranked below the official teams, among themselves (PLAN.md section 9.6). */
		unofficial: integer({ mode: 'boolean' }).notNull().default(false),
		createdAt: now()
	},
	(t) => [
		index('teams_contest').on(t.contestId),
		uniqueIndex('teams_account').on(t.contestId, t.accountId),
		uniqueIndex('teams_login').on(t.contestLoginId)
	]
);

export const sessions = sqliteTable(
	'sessions',
	{
		/** SHA-256 of the cookie token, hex. */
		tokenHash: text().primaryKey(),
		accountId: text().references(() => accounts.id),
		contestLoginId: text().references(() => contestLogins.id),
		createdAt: now(),
		lastSeenAt: integer().notNull(),
		expiresAt: integer().notNull(),
		userAgent: text()
	},
	(t) => [index('sessions_account').on(t.accountId), index('sessions_login').on(t.contestLoginId)]
);

export const emailTokens = sqliteTable(
	'email_tokens',
	{
		tokenHash: text().primaryKey(),
		accountId: text()
			.notNull()
			.references(() => accounts.id),
		purpose: text({ enum: ['confirm', 'reset'] }).notNull(),
		/** The address the link went to. Confirming marks this address verified. */
		email: text().notNull(),
		expiresAt: integer().notNull(),
		usedAt: integer(),
		createdAt: now()
	},
	(t) => [index('email_tokens_account').on(t.accountId)]
);

export const activity = sqliteTable(
	'activity',
	{
		id: text().primaryKey(),
		/** Null for site-wide actions. */
		contestId: text().references(() => contests.id),
		actorAccountId: text().references(() => accounts.id),
		actorLoginId: text().references(() => contestLogins.id),
		action: text().notNull(),
		/** What it affected, as text: a username, an email, a setting name. */
		target: text(),
		details: text({ mode: 'json' }),
		at: now()
	},
	(t) => [
		index('activity_contest').on(t.contestId, t.at),
		index('activity_at').on(t.at),
		index('activity_action').on(t.action, t.at)
	]
);

// ---------------------------------------------------------------------------------------------
// Step 3: languages and problems (PLAN.md sections 4.2 and 6).
//
// Files (tests, checkers, statement images) live in R2 under `blobs/<sha256 hex>`, and rows store
// only the hash. See `src/lib/server/blobs.ts`.
// ---------------------------------------------------------------------------------------------

/**
 * A language profile. Commands are argv arrays, run inside the sandbox with the box as the
 * working directory. `{memory_mb}` in a command becomes the run's memory limit in MB, before the
 * memory factor (for Java's -Xmx).
 */
export const languages = sqliteTable('languages', {
	/** Short and stable, like "cpp" or "python3". Submissions point at it. */
	id: text().primaryKey(),
	name: text().notNull(),
	/** The exact toolchain version, shown to teams. */
	version: text().notNull().default(''),
	/** File name the source is saved as, like "main.cpp" or "Main.java". */
	sourceName: text().notNull(),
	/** File extensions for uploads, without the dot. */
	extensions: text({ mode: 'json' }).$type<string[]>().notNull(),
	/** Null for languages with no compile step. */
	compileCmd: text({ mode: 'json' }).$type<string[] | null>(),
	runCmd: text({ mode: 'json' }).$type<string[]>().notNull(),
	timeFactor: real().notNull().default(1),
	memoryFactor: real().notNull().default(1),
	/** pids.max for runs. Java, C# and Kotlin start many threads. */
	maxProcesses: integer().notNull().default(1),
	/** CodeMirror language for the editor. */
	editorMode: text().notNull(),
	/** Shown to teams, like "Name your public class Main." */
	notes: text().notNull().default(''),
	enabled: integer({ mode: 'boolean' }).notNull().default(true),
	ord: integer().notNull().default(0),
	createdAt: now()
});

export const PROBLEM_KINDS = ['standard', 'interactive', 'testbox'] as const;
export type ProblemKind = (typeof PROBLEM_KINDS)[number];
export const PROBLEM_VISIBILITY = ['contest', 'shared', 'archive'] as const;
export type ProblemVisibility = (typeof PROBLEM_VISIBILITY)[number];

export const problems = sqliteTable(
	'problems',
	{
		id: text().primaryKey(),
		/** Lowercase, unique across the site. */
		slug: text().notNull(),
		visibility: text({ enum: PROBLEM_VISIBILITY }).notNull().default('contest'),
		createdBy: text().notNull(),
		/** The version the editor works on. */
		currentVersion: integer().notNull().default(1),
		/** 1 to 5. */
		difficulty: integer(),
		/** The version the practice archive shows, once published. */
		archiveVersion: integer(),
		archivedAt: integer(),
		createdAt: now()
	},
	(t) => [uniqueIndex('problems_slug').on(t.slug), index('problems_visibility').on(t.visibility)]
);

/** A program a problem runs: a checker, an interactor or a test box's hidden program. */
export type ProgramRef = {
	hash: string;
	languageId: string;
	fileName: string;
	/** Other files compiled alongside it, like a checker's `validate.h`. */
	extraFiles?: { name: string; hash: string }[];
};
export type ProblemPrograms = {
	/** Kattis output validator interface: `checker input answer feedback_dir < output`, 42 accepts. */
	checker?: ProgramRef;
	interactor?: ProgramRef;
	testbox?: ProgramRef;
};

/**
 * One version of a problem. A version can be edited in place until it's frozen. It freezes when
 * the first submission is judged against it, when a contest using it starts, or when it's
 * published to the archive. Editing a frozen version makes a new one.
 */
export const problemVersions = sqliteTable(
	'problem_versions',
	{
		problemId: text()
			.notNull()
			.references(() => problems.id),
		version: integer().notNull(),
		title: text().notNull(),
		statementMd: text().notNull().default(''),
		kind: text({ enum: PROBLEM_KINDS }).notNull().default('standard'),
		/** Partial overrides, read only through `resolveSettings`. */
		settings: text({ mode: 'json' }).notNull().default({}),
		programs: text({ mode: 'json' }).$type<ProblemPrograms>().notNull().default({}),
		createdBy: text().notNull(),
		createdAt: now(),
		updatedAt: integer(),
		frozenAt: integer()
	},
	(t) => [primaryKey({ columns: [t.problemId, t.version] })]
);

/** Ordered tests of a problem version. Samples are judged too, and shown on the problem page. */
export const problemTests = sqliteTable(
	'problem_tests',
	{
		problemId: text()
			.notNull()
			.references(() => problems.id),
		version: integer().notNull(),
		/** 1-based, in judging order. */
		ord: integer().notNull(),
		/** From the package, like "sample/1" or "secret/big-03". */
		name: text().notNull(),
		isSample: integer({ mode: 'boolean' }).notNull().default(false),
		inputHash: text().notNull(),
		answerHash: text().notNull(),
		inputSize: integer().notNull(),
		answerSize: integer().notNull(),
		/**
		 * Interactive samples only: the exchange to show on the problem page, as a Kattis
		 * `.interaction` file (`<` lines from the interactor, `>` lines from the submission).
		 */
		interactionHash: text()
	},
	(t) => [primaryKey({ columns: [t.problemId, t.version, t.ord] })]
);

/**
 * Solutions kept with a problem for staff to test it: the Kattis package's `submissions/`
 * folder. They belong to the problem, not a version, so adding one never starts a new version,
 * and any version can be checked against them.
 */
export const problemSolutions = sqliteTable(
	'problem_solutions',
	{
		id: text().primaryKey(),
		problemId: text()
			.notNull()
			.references(() => problems.id),
		/** File name, like "solution.py". Unique within the problem. */
		name: text().notNull(),
		languageId: text().notNull(),
		/** The verdict it should get, like "AC" or "TLE". */
		expected: text().notNull(),
		sourceHash: text().notNull(),
		sourceSize: integer().notNull(),
		createdBy: text().notNull(),
		createdAt: now()
	},
	(t) => [uniqueIndex('problem_solutions_name').on(t.problemId, t.name)]
);

/** Statement images and attachments teams can download. */
export const problemFiles = sqliteTable(
	'problem_files',
	{
		problemId: text()
			.notNull()
			.references(() => problems.id),
		version: integer().notNull(),
		/** As the statement refers to it, like "figure.png". */
		name: text().notNull(),
		kind: text({ enum: ['image', 'attachment'] }).notNull(),
		hash: text().notNull(),
		size: integer().notNull(),
		contentType: text().notNull()
	},
	(t) => [primaryKey({ columns: [t.problemId, t.version, t.name] })]
);

export const tags = sqliteTable(
	'tags',
	{
		id: text().primaryKey(),
		slug: text().notNull(),
		name: text().notNull()
	},
	(t) => [uniqueIndex('tags_slug').on(t.slug)]
);

export const problemTags = sqliteTable(
	'problem_tags',
	{
		problemId: text()
			.notNull()
			.references(() => problems.id),
		tagId: text()
			.notNull()
			.references(() => tags.id)
	},
	(t) => [primaryKey({ columns: [t.problemId, t.tagId] }), index('problem_tags_tag').on(t.tagId)]
);

export const contestProblems = sqliteTable(
	'contest_problems',
	{
		contestId: text()
			.notNull()
			.references(() => contests.id),
		problemId: text()
			.notNull()
			.references(() => problems.id),
		/** The pinned version. */
		version: integer().notNull(),
		/** "A", "B", ... Sorts the problem list. */
		letter: text().notNull(),
		/** Division IDs that get this problem. Null means every division. */
		divisions: text({ mode: 'json' }).$type<string[] | null>(),
		addedAt: now()
	},
	(t) => [
		primaryKey({ columns: [t.contestId, t.problemId] }),
		uniqueIndex('contest_problems_letter').on(t.contestId, t.letter),
		index('contest_problems_problem').on(t.problemId)
	]
);

// ---------------------------------------------------------------------------------------------
// Step 4: judging (PLAN.md sections 3 and 4).
//
// D1 is the record. The ContestRoom Durable Object keeps the queue in memory and rebuilds it from
// these rows when it wakes, including who holds each lease.
// ---------------------------------------------------------------------------------------------

export const SUBMISSION_STATES = ['queued', 'judging', 'done'] as const;
export type SubmissionState = (typeof SUBMISSION_STATES)[number];

/**
 * Official submissions. Practice submissions (PLAN.md section 6.2) have no contest or team, and
 * carry the account instead. Sample runs are never stored.
 */
export const submissions = sqliteTable(
	'submissions',
	{
		id: text().primaryKey(),
		/** Null for practice. */
		contestId: text().references(() => contests.id),
		/** Null for practice. */
		teamId: text().references(() => teams.id),
		/** Practice only. */
		accountId: text().references(() => accounts.id),
		problemId: text()
			.notNull()
			.references(() => problems.id),
		/** The problem version it was last judged against. */
		version: integer().notNull(),
		languageId: text()
			.notNull()
			.references(() => languages.id),
		/** Blob hash of the source (`src/lib/server/blobs.ts`). */
		sourceHash: text().notNull(),
		sourceSize: integer().notNull(),
		/** Contest time when it arrived. Null for practice and for contests with no start time. */
		contestTimeMs: integer(),
		/** Sent after the contest ended, so it never changes the board. */
		afterContest: integer({ mode: 'boolean' }).notNull().default(false),
		state: text({ enum: SUBMISSION_STATES }).notNull().default('queued'),
		/** Null until judged. After an override, the judge's verdict. */
		verdict: text(),
		/** Whether teams and the board see the verdict. False means held for a judge, or not judged. */
		published: integer({ mode: 'boolean' }).notNull().default(false),
		/** Highest CPU time and memory over all tests. */
		timeMs: integer(),
		memoryKb: integer(),
		/** Compiler output, capped. Teams see it on a Compile Error. */
		compileOutput: text(),
		/** What went wrong on our side, for judges. Never shown to teams. */
		judgeMessage: text(),
		/** A note for the team from the judge who last overrode or confirmed the verdict. */
		note: text(),
		/** Random per handout. A result counts only if it carries the current lease. */
		leaseToken: text(),
		leaseExpiresAt: integer(),
		/** How many times a slot has taken it, so a submission that kills judges can't loop. */
		attempts: integer().notNull().default(0),
		/** The judge reviewing it: an account or contest login ID, with a name for the queue. */
		claimedBy: text(),
		claimedByName: text(),
		claimExpiresAt: integer(),
		/** Bumped on every judge-visible change. Overrides against an old value are refused. */
		rowVersion: integer().notNull().default(0),
		createdAt: now(),
		judgedAt: integer()
	},
	(t) => [
		index('submissions_contest').on(t.contestId, t.createdAt),
		index('submissions_contest_state').on(t.contestId, t.state),
		index('submissions_team').on(t.teamId, t.createdAt),
		index('submissions_account').on(t.accountId, t.createdAt),
		index('submissions_problem').on(t.problemId, t.version)
	]
);

/** One row per test of a submission's current judging. Replaced when a rejudge is applied. */
export const testResults = sqliteTable(
	'test_results',
	{
		submissionId: text()
			.notNull()
			.references(() => submissions.id),
		ord: integer().notNull(),
		verdict: text().notNull(),
		timeMs: integer().notNull(),
		wallMs: integer().notNull().default(0),
		memoryKb: integer().notNull(),
		exitCode: integer(),
		signal: integer(),
		/** A near-limit TLE ran twice. This is the slower run, which didn't count. */
		slowerTimeMs: integer(),
		/** Not run, for example once the total time was used up. */
		skipped: integer({ mode: 'boolean' }).notNull().default(false),
		/** From the comparison or the checker, for judges. */
		message: text(),
		/** Capped stderr. */
		stderr: text(),
		/** R2 key of the program's output, failing tests only, up to the display cap. */
		outputKey: text(),
		outputBytes: integer().notNull().default(0),
		outputTruncated: integer({ mode: 'boolean' }).notNull().default(false)
	},
	(t) => [primaryKey({ columns: [t.submissionId, t.ord] })]
);

/** The audit log (PLAN.md section 4.7). Contest submissions only, never practice or sample runs. */
export const verdictChanges = sqliteTable(
	'verdict_changes',
	{
		id: text().primaryKey(),
		submissionId: text()
			.notNull()
			.references(() => submissions.id),
		contestId: text()
			.notNull()
			.references(() => contests.id),
		/** Null for the first verdict. */
		fromVerdict: text(),
		toVerdict: text().notNull(),
		fromPublished: integer({ mode: 'boolean' }),
		toPublished: integer({ mode: 'boolean' }).notNull(),
		/** judged: the system's verdict. confirm: a judge published a held one unchanged. */
		reason: text({ enum: ['judged', 'confirm', 'override', 'rejudge'] }).notNull(),
		byAccountId: text().references(() => accounts.id),
		byLoginId: text().references(() => contestLogins.id),
		rejudgeId: text(),
		note: text(),
		at: now()
	},
	(t) => [
		index('verdict_changes_submission').on(t.submissionId, t.at),
		index('verdict_changes_contest').on(t.contestId, t.at)
	]
);

export const REJUDGE_SCOPES = ['submission', 'problem', 'contest'] as const;
export type RejudgeScope = (typeof REJUDGE_SCOPES)[number];
export const REJUDGE_STATES = ['running', 'ready', 'applied', 'discarded'] as const;
export type RejudgeState = (typeof REJUDGE_STATES)[number];

/**
 * A rejudge of one submission, a problem or a contest. With `preview`, results wait in
 * `rejudge_items` until an admin applies or discards them. Without it, each result applies as it
 * arrives.
 */
export const rejudges = sqliteTable(
	'rejudges',
	{
		id: text().primaryKey(),
		contestId: text()
			.notNull()
			.references(() => contests.id),
		scope: text({ enum: REJUDGE_SCOPES }).notNull(),
		problemId: text().references(() => problems.id),
		submissionId: text().references(() => submissions.id),
		preview: integer({ mode: 'boolean' }).notNull().default(false),
		state: text({ enum: REJUDGE_STATES }).notNull().default('running'),
		total: integer().notNull().default(0),
		done: integer().notNull().default(0),
		createdBy: text().notNull(),
		createdByName: text().notNull(),
		createdAt: now(),
		finishedAt: integer()
	},
	(t) => [index('rejudges_contest').on(t.contestId, t.createdAt)]
);

/** One submission in a rejudge, with its new result until it's applied. */
export const rejudgeItems = sqliteTable(
	'rejudge_items',
	{
		rejudgeId: text()
			.notNull()
			.references(() => rejudges.id),
		submissionId: text()
			.notNull()
			.references(() => submissions.id),
		/** The problem version this rejudge uses: the contest's pinned one when it started. */
		version: integer().notNull(),
		state: text({ enum: SUBMISSION_STATES }).notNull().default('queued'),
		leaseToken: text(),
		leaseExpiresAt: integer(),
		attempts: integer().notNull().default(0),
		oldVerdict: text(),
		newVerdict: text(),
		/** The judge's full result as JSON, applied to the submission later in preview mode. */
		result: text({ mode: 'json' }),
		appliedAt: integer()
	},
	(t) => [
		primaryKey({ columns: [t.rejudgeId, t.submissionId] }),
		index('rejudge_items_state').on(t.rejudgeId, t.state),
		index('rejudge_items_submission').on(t.submissionId)
	]
);

/**
 * Test box queries (PLAN.md section 7.2): what a team or practice account sent the hidden program
 * and what came back, so judges can see how a team worked it out. Separate from the audit log.
 * Input and output live in R2 under `testbox/<id>/`.
 */
export const testboxQueries = sqliteTable(
	'testbox_queries',
	{
		id: text().primaryKey(),
		/** Both null for practice. */
		contestId: text().references(() => contests.id),
		teamId: text().references(() => teams.id),
		/** Practice only. */
		accountId: text().references(() => accounts.id),
		problemId: text()
			.notNull()
			.references(() => problems.id),
		version: integer().notNull(),
		inputBytes: integer().notNull(),
		outputBytes: integer().notNull(),
		/** The first 4 KB of the input and output. Null once the query is no longer kept. */
		input: text(),
		output: text(),
		/** Empty when the program ran cleanly, else what went wrong, like "TLE". */
		verdict: text().notNull().default(''),
		timeMs: integer().notNull().default(0),
		/** Contest time when it arrived, for query penalties. Null for practice. */
		contestTimeMs: integer(),
		createdAt: now()
	},
	(t) => [
		index('testbox_queries_team').on(t.contestId, t.teamId, t.problemId),
		index('testbox_queries_account').on(t.accountId, t.problemId)
	]
);

/** Queries sent per asker and problem, for the query cap. Never goes down when old queries go. */
export const testboxCounts = sqliteTable(
	'testbox_counts',
	{
		/** "team:<id>" or "account:<id>". */
		asker: text().notNull(),
		problemId: text()
			.notNull()
			.references(() => problems.id),
		count: integer().notNull().default(0)
	},
	(t) => [primaryKey({ columns: [t.asker, t.problemId] })]
);

// ---------------------------------------------------------------------------------------------
// Step 8: the team side (PLAN.md section 8).
// ---------------------------------------------------------------------------------------------

/**
 * Questions from teams and the judges' answers. A public answer goes to every team and never
 * shows who asked.
 */
export const clarifications = sqliteTable(
	'clarifications',
	{
		id: text().primaryKey(),
		contestId: text()
			.notNull()
			.references(() => contests.id),
		teamId: text()
			.notNull()
			.references(() => teams.id),
		/** Null for a question about the contest in general. */
		problemId: text().references(() => problems.id),
		question: text().notNull(),
		answer: text(),
		/** Whether the answer went to every team. */
		public: integer({ mode: 'boolean' }).notNull().default(false),
		answeredByAccountId: text().references(() => accounts.id),
		answeredByLoginId: text().references(() => contestLogins.id),
		answeredAt: integer(),
		createdAt: now()
	},
	(t) => [
		index('clarifications_contest').on(t.contestId, t.createdAt),
		index('clarifications_team').on(t.teamId, t.createdAt)
	]
);

/** Notices from judges to every team in a contest. */
export const announcements = sqliteTable(
	'announcements',
	{
		id: text().primaryKey(),
		contestId: text()
			.notNull()
			.references(() => contests.id),
		body: text().notNull(),
		byAccountId: text().references(() => accounts.id),
		byLoginId: text().references(() => contestLogins.id),
		at: now()
	},
	(t) => [index('announcements_contest').on(t.contestId, t.at)]
);

// ---------------------------------------------------------------------------------------------
// Step 9: contest day extras (PLAN.md sections 11, 12 and 14).
// ---------------------------------------------------------------------------------------------

/**
 * One balloon per team and problem, made when the team first solves it (PLAN.md section 11). The
 * contest room keeps these in step with the board, so an overturned Accepted marks its balloon
 * revoked, and a runner who already delivered it takes it back.
 */
export const balloons = sqliteTable(
	'balloons',
	{
		id: text().primaryKey(),
		contestId: text()
			.notNull()
			.references(() => contests.id),
		teamId: text()
			.notNull()
			.references(() => teams.id),
		problemId: text()
			.notNull()
			.references(() => problems.id),
		/** The first official solve of the problem in the contest. */
		firstSolve: integer({ mode: 'boolean' }).notNull().default(false),
		/** Account or contest login ID of the runner who has it. */
		claimedBy: text(),
		claimedByName: text(),
		claimedAt: integer(),
		deliveredAt: integer(),
		/** The solve went away (an override or rejudge). */
		revokedAt: integer(),
		/** A runner took back a revoked balloon that was already delivered. */
		returnedAt: integer(),
		createdAt: now()
	},
	(t) => [
		uniqueIndex('balloons_cell').on(t.contestId, t.teamId, t.problemId),
		index('balloons_contest').on(t.contestId, t.createdAt)
	]
);

/**
 * A printed problemset (PLAN.md section 12): the PDF in R2 and the problem versions it shows.
 * The newest lock for a contest and division is the current one.
 */
export const problemsetLocks = sqliteTable(
	'problemset_locks',
	{
		id: text().primaryKey(),
		contestId: text()
			.notNull()
			.references(() => contests.id),
		/** Null for the problemset with every problem. */
		divisionId: text().references(() => divisions.id),
		pdfKey: text().notNull(),
		pdfSize: integer().notNull(),
		/** Each problem's letter, version and when that version last changed. */
		versions: text({ mode: 'json' })
			.notNull()
			.$type<{ problemId: string; letter: string; version: number; updatedAt: number | null }[]>(),
		/** The cover and sponsors it printed, hashed, so a change marks the PDF out of date. */
		coverHash: text(),
		lockedBy: text().notNull(),
		lockedByName: text().notNull(),
		lockedAt: now()
	},
	(t) => [index('problemset_locks_contest').on(t.contestId, t.divisionId, t.lockedAt)]
);

/**
 * A contest's sponsors, in `position` order, for the problemset cover, the projector and printed
 * standings. Logos live in R2 under `logos/<sha256>`, shared by every row with the same picture.
 */
export const sponsors = sqliteTable(
	'sponsors',
	{
		id: text().primaryKey(),
		contestId: text()
			.notNull()
			.references(() => contests.id),
		name: text().notNull(),
		url: text(),
		logoKey: text().notNull(),
		/** Prints bigger, for a headline sponsor. */
		large: integer({ mode: 'boolean' }).notNull().default(false),
		position: integer().notNull(),
		createdAt: now()
	},
	(t) => [index('sponsors_contest').on(t.contestId, t.position)]
);
