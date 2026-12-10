/**
 * D1 schema (PLAN.md section 15). IDs are ULIDs, times are UTC milliseconds.
 *
 * Step 2 has the tables for accounts, logins, sessions, contests, staff, teams and the activity
 * log. Step 3 adds languages and problems. Judging and the rest arrive with the build steps that
 * use them.
 */
import { sql } from 'drizzle-orm';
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
		/** Contest logins stop working once a contest is closed. */
		state: text({ enum: ['setup', 'ready', 'closed'] })
			.notNull()
			.default('setup'),
		createdBy: text().notNull(),
		createdAt: now()
	},
	(t) => [uniqueIndex('contests_slug').on(t.slug)]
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
		answerSize: integer().notNull()
	},
	(t) => [primaryKey({ columns: [t.problemId, t.version, t.ord] })]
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
		/** Balloon colour, as #rrggbb. */
		color: text(),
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
