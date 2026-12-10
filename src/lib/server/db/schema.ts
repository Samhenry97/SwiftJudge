/**
 * D1 schema (PLAN.md section 15). IDs are ULIDs, times are UTC milliseconds.
 *
 * Step 2 has the tables for accounts, logins, sessions, contests, staff, teams and the activity
 * log. Problems, judging and the rest arrive with the build steps that use them.
 */
import { sql } from 'drizzle-orm';
import {
	index,
	integer,
	primaryKey,
	sqliteTable,
	text,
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
