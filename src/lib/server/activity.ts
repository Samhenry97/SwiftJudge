/** The activity log (PLAN.md section 2): what staff and admins do, plus contest login sign-ins. */
import { and, desc, eq, lt, type SQL } from 'drizzle-orm';
import type { Db } from './db/index.ts';
import { accounts, activity, contestLogins, contests } from './db/schema.ts';
import { ulid } from './ids.ts';
import type { Viewer } from './session.ts';

export const ACTIONS = {
	'account.admin_granted': 'Made a site admin',
	'account.admin_removed': 'Removed as site admin',
	'contest.created': 'Created the contest',
	'contest.duplicated': 'Created the contest as a copy',
	'contest.closed': 'Closed the contest',
	'contest.reopened': 'Reopened the contest',
	'contest.settings_changed': 'Changed contest settings',
	'contest.problem_added': 'Added a problem',
	'contest.problem_removed': 'Removed a problem',
	'contest.problem_changed': "Changed a problem's letter or divisions",
	'contest.problem_version': 'Moved a problem to another version',
	'clock.scheduled': 'Changed the contest times',
	'clock.started': 'Started the contest',
	'clock.paused': 'Paused the contest',
	'clock.resumed': 'Resumed the contest',
	'clock.extended': 'Extended the contest',
	'board.unfrozen': 'Unfroze the board',
	'board.refrozen': 'Froze the board again',
	'board.names_shown': 'Showed real team names',
	'board.names_hidden': 'Hid team names again',
	'reveal.started': 'Started the reveal',
	'reveal.stopped': 'Stopped the reveal',
	'problemset.locked': 'Locked the problemset',
	'problemset.cover_changed': 'Changed the problemset cover',
	'sponsor.added': 'Added a sponsor',
	'sponsor.changed': 'Changed a sponsor',
	'sponsor.removed': 'Removed a sponsor',
	'contest.archived': 'Saved a contest archive',
	'division.created': 'Added a division',
	'division.changed': 'Changed a division',
	'division.deleted': 'Deleted a division',
	'team.changed': 'Changed a team',
	'language.created': 'Added a language',
	'language.changed': 'Changed a language',
	'login.created': 'Created a login',
	'login.password_reset': 'Reset a password',
	'login.disabled': 'Turned off a login',
	'login.enabled': 'Turned on a login',
	'login.signed_in': 'Signed in',
	'problem.created': 'Created a problem',
	'problem.imported': 'Imported a problem package',
	'problem.version_created': 'Started a new problem version',
	'problem.visibility': 'Changed who can see a problem',
	'problem.tags': "Changed a problem's tags",
	'problem.solution_added': 'Added a solution to a problem',
	'problem.solution_removed': 'Removed a solution from a problem',
	'staff.added': 'Added staff',
	'staff.removed': 'Removed staff',
	'tag.created': 'Added a tag',
	'tag.renamed': 'Renamed a tag',
	'tag.deleted': 'Deleted a tag',
	'verdict.confirmed': 'Confirmed a verdict',
	'verdict.overridden': 'Changed a verdict',
	'rejudge.started': 'Started a rejudge',
	'rejudge.applied': 'Applied a rejudge',
	'rejudge.discarded': 'Discarded a rejudge',
	'judges.stopped': 'Stopped a judge',
	'judges.limits_changed': 'Changed the site judge limits',
	'clarification.answered': 'Answered a clarification',
	'announcement.posted': 'Posted an announcement',
	'announcement.deleted': 'Deleted an announcement'
} as const;

export type Action = keyof typeof ACTIONS;

export function actorOf(viewer: Viewer | null) {
	return {
		actorAccountId: viewer?.kind === 'account' ? viewer.account.id : null,
		actorLoginId: viewer?.kind === 'login' ? viewer.login.id : null
	};
}

export type ActivityEntry = {
	contestId?: string | null;
	action: Action;
	target?: string | null;
	details?: Record<string, unknown> | null;
};

/** Build the insert so callers can batch it with the change it records. */
export function activityRow(db: Db, viewer: Viewer | null, entry: ActivityEntry) {
	return db.insert(activity).values({
		id: ulid(),
		contestId: entry.contestId ?? null,
		...actorOf(viewer),
		action: entry.action,
		target: entry.target ?? null,
		details: entry.details ?? null
	});
}

export const logActivity = (db: Db, viewer: Viewer | null, entry: ActivityEntry) =>
	activityRow(db, viewer, entry);

export type ActivityFilter = {
	contestId?: string;
	action?: string;
	/** An account username or contest login username. */
	actor?: string;
	/** Show entries older than this ID, for paging. */
	before?: string;
};

export const PAGE_SIZE = 100;

/** Activity entries, newest first, with names for the actor and contest. */
export async function listActivity(db: Db, filter: ActivityFilter) {
	const where: SQL[] = [];
	if (filter.contestId) where.push(eq(activity.contestId, filter.contestId));
	if (filter.action && filter.action in ACTIONS) where.push(eq(activity.action, filter.action));
	if (filter.before) where.push(lt(activity.id, filter.before));
	let rows = await db
		.select({
			id: activity.id,
			at: activity.at,
			action: activity.action,
			target: activity.target,
			details: activity.details,
			accountName: accounts.username,
			loginName: contestLogins.username,
			loginRole: contestLogins.role,
			contestSlug: contests.slug,
			contestName: contests.name
		})
		.from(activity)
		.leftJoin(accounts, eq(accounts.id, activity.actorAccountId))
		.leftJoin(contestLogins, eq(contestLogins.id, activity.actorLoginId))
		.leftJoin(contests, eq(contests.id, activity.contestId))
		.where(where.length ? and(...where) : undefined)
		.orderBy(desc(activity.id))
		.limit(filter.actor ? 1000 : PAGE_SIZE + 1);
	if (filter.actor) {
		const who = filter.actor.trim().toLowerCase();
		rows = rows.filter((r) => r.accountName === who || r.loginName === who);
	}
	const more = rows.length > PAGE_SIZE;
	rows = rows.slice(0, PAGE_SIZE);
	return {
		more,
		entries: rows.map((r) => ({
			id: r.id,
			at: r.at,
			action: r.action,
			label: ACTIONS[r.action as Action] ?? r.action,
			target: r.target,
			actor: r.accountName ?? r.loginName ?? 'System',
			actorIsLogin: r.loginName !== null,
			contest: r.contestSlug ? { slug: r.contestSlug, name: r.contestName ?? '' } : null
		}))
	};
}
