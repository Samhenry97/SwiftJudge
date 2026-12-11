/** Contest lists, creation and copies. */
import { and, asc, desc, eq, inArray, or, sql } from 'drizzle-orm';
import type { Db } from './db/index.ts';
import {
	contestPauses,
	contestProblems,
	contestStaff,
	contests,
	divisions,
	teams
} from './db/schema.ts';
import { clockState, problemsOpen, type ClockInput } from '../clock.ts';
import { activityRow } from './activity.ts';
import { randomToken, ulid } from './ids.ts';
import { offsetOf, type Paging } from './paging.ts';
import type { AccountViewer } from './session.ts';
import { slugify } from '../usernames.ts';
import { field } from './forms.ts';

export const contestSummary = {
	id: contests.id,
	slug: contests.slug,
	name: contests.name,
	visibility: contests.visibility,
	state: contests.state,
	startsAt: contests.startsAt,
	durationMs: contests.durationMs
};

/** One page of contests, newest first. Open contests only, unless `all`. */
export async function listContests(db: Db, paging: Paging, all = false) {
	const where = all ? undefined : eq(contests.visibility, 'open');
	const [rows, [count]] = await Promise.all([
		db
			.select(contestSummary)
			.from(contests)
			.where(where)
			.orderBy(desc(contests.createdAt), desc(contests.id))
			.limit(paging.perPage)
			.offset(offsetOf(paging)),
		db
			.select({ n: sql<number>`count(*)` })
			.from(contests)
			.where(where)
	]);
	return { rows, total: Number(count?.n ?? 0) };
}

/** Groups by phase, then soonest start for upcoming contests and newest first for the rest. */
const listOrder = (now: number) => [
	sql`case
		when ${contests.state} = 'closed' then 3
		when ${contests.startsAt} is null then 2
		when ${contests.startsAt} > ${now} then 1
		when ${contests.durationMs} is not null and ${contests.startsAt} + ${contests.durationMs} <= ${now} then 3
		else 0 end`,
	sql`case when ${contests.startsAt} > ${now} then ${contests.startsAt} else -coalesce(${contests.startsAt}, ${contests.createdAt}) end`,
	desc(contests.id)
];

/**
 * Spelled out because Drizzle leaves columns unqualified in a one-table query, and a bare "id"
 * inside a subquery would mean the subquery's own table.
 */
const contestId = sql.raw('"contests"."id"');

/**
 * The home page list: open contests, plus any where this account is staff or has a team. Running
 * contests come first, then upcoming ones by start, then permanent ones, then finished and closed
 * ones. Each row says whether the account joined, its staff role, and some counts.
 */
export async function contestList(db: Db, accountId: string | null, paging: Paging, now: number) {
	const open = eq(contests.visibility, 'open');
	const where = accountId
		? or(
				open,
				inArray(
					contests.id,
					db
						.select({ id: contestStaff.contestId })
						.from(contestStaff)
						.where(eq(contestStaff.accountId, accountId))
				),
				inArray(
					contests.id,
					db.select({ id: teams.contestId }).from(teams).where(eq(teams.accountId, accountId))
				)
			)
		: open;
	const [rows, [count]] = await Promise.all([
		db
			.select({
				...contestSummary,
				freezeAtMs: contests.freezeAtMs,
				problems: sql<number>`(select count(*) from ${contestProblems} cp where cp.contest_id = ${contestId})`,
				joinedCount: sql<number>`(select count(*) from ${teams} t where t.contest_id = ${contestId})`,
				divisions: sql<
					string | null
				>`(select group_concat(d.name, ', ') from ${divisions} d where d.contest_id = ${contestId})`
			})
			.from(contests)
			.where(where)
			.orderBy(...listOrder(now))
			.limit(paging.perPage)
			.offset(offsetOf(paging)),
		db
			.select({ n: sql<number>`count(*)` })
			.from(contests)
			.where(where)
	]);
	const ids = rows.map((c) => c.id);
	const [staff, joined, pauses] = ids.length
		? await Promise.all([
				accountId
					? db
							.select({ contestId: contestStaff.contestId, role: contestStaff.role })
							.from(contestStaff)
							.where(
								and(eq(contestStaff.accountId, accountId), inArray(contestStaff.contestId, ids))
							)
					: [],
				accountId
					? db
							.select({ contestId: teams.contestId })
							.from(teams)
							.where(and(eq(teams.accountId, accountId), inArray(teams.contestId, ids)))
					: [],
				db
					.select({
						contestId: contestPauses.contestId,
						pausedAt: contestPauses.pausedAt,
						resumedAt: contestPauses.resumedAt
					})
					.from(contestPauses)
					.where(inArray(contestPauses.contestId, ids))
					.orderBy(asc(contestPauses.pausedAt))
			])
		: [[], [], []];
	const roles = new Map(staff.map((st) => [st.contestId, st.role]));
	const joinedIds = new Set(joined.map((j) => j.contestId));
	return {
		rows: rows.map(({ freezeAtMs, ...c }) => {
			const clock = clockState(
				{
					startsAt: c.startsAt,
					durationMs: c.durationMs,
					freezeAtMs,
					pauses: pauses.filter((p) => p.contestId === c.id)
				},
				now
			);
			const role = roles.get(c.id) ?? null;
			return {
				...c,
				phase: clock.phase,
				endsAt: clock.endsAt,
				// The count would tell teams how many problems are coming, so wait for the start.
				problems: clock.phase === 'before' && !role ? null : Number(c.problems),
				joinedCount: Number(c.joinedCount),
				role,
				joined: joinedIds.has(c.id)
			};
		}),
		total: Number(count?.n ?? 0)
	};
}

export function slugProblem(slug: string): string | null {
	if (slug.length < 2 || slug.length > 48) return 'Use 2 to 48 characters for the address.';
	if (!/^[a-z0-9]([a-z0-9-]*[a-z0-9])?$/.test(slug)) {
		return 'Use lowercase letters, numbers and dashes in the address.';
	}
	return null;
}

export const suggestSlug = (name: string) => slugify(name).replace(/\./g, '-').slice(0, 48);

export type ContestFields = { name: string; slug: string; visibility: 'open' | 'private' };

/** Reads and checks the name, address and kind from a new contest or copy form. */
export async function contestFields(
	db: Db,
	form: FormData
): Promise<{ values: ContestFields; error?: string }> {
	const name = field(form, 'name', 200).trim();
	const slug = (field(form, 'slug', 100).trim().toLowerCase() || suggestSlug(name)).slice(0, 48);
	const visibility = field(form, 'visibility') === 'open' ? 'open' : 'private';
	const values = { name, slug, visibility } as const;
	if (!name) return { values, error: 'Give the contest a name.' };
	if (name.length > 120) return { values, error: 'Use at most 120 characters.' };
	const problem = slugProblem(slug);
	if (problem) return { values, error: problem };
	const [taken] = await db
		.select({ id: contests.id })
		.from(contests)
		.where(eq(contests.slug, slug))
		.limit(1);
	if (taken) return { values, error: `Another contest already uses /c/${slug}.` };
	return { values };
}

export async function createContest(db: Db, viewer: AccountViewer, input: ContestFields) {
	const id = ulid();
	await db.batch([
		db.insert(contests).values({
			id,
			slug: input.slug,
			name: input.name,
			visibility: input.visibility,
			audienceToken: randomToken(),
			createdBy: viewer.account.id
		}),
		activityRow(db, viewer, { contestId: id, action: 'contest.created', target: input.name })
	]);
	return id;
}

/**
 * Whether an open copy of this contest would show its problems early. Its problems must already
 * be public: the contest is over or closed, or it's open and its problems are out.
 */
export function copyWouldLeak(
	contest: { visibility: 'open' | 'private'; state: string },
	clock: ClockInput,
	now: number
) {
	if (contest.state === 'closed') return false;
	if (clockState(clock, now).phase === 'over') return false;
	return !(contest.visibility === 'open' && problemsOpen(contest, clock, now));
}

/**
 * A new contest with the source's settings, length, freeze, divisions and problems (same pinned
 * versions, letters and colours). Teams, logins, staff, submissions, clarifications and
 * announcements stay behind, and the copy has no start time.
 */
export async function duplicateContest(
	db: Db,
	viewer: AccountViewer,
	source: typeof contests.$inferSelect,
	input: ContestFields
) {
	const id = ulid();
	const [divs, probs] = await Promise.all([
		db.select().from(divisions).where(eq(divisions.contestId, source.id)),
		db.select().from(contestProblems).where(eq(contestProblems.contestId, source.id))
	]);
	const divisionIds = new Map(divs.map((d) => [d.id, ulid()]));
	await db.batch([
		db.insert(contests).values({
			id,
			slug: input.slug,
			name: input.name,
			visibility: input.visibility,
			durationMs: source.durationMs,
			freezeAtMs: source.freezeAtMs,
			settings: source.settings,
			audienceToken: randomToken(),
			createdBy: viewer.account.id
		}),
		...divs.map((d) =>
			db.insert(divisions).values({
				id: divisionIds.get(d.id)!,
				contestId: id,
				name: d.name,
				aliasPrefix: d.aliasPrefix,
				audienceToken: randomToken()
			})
		),
		...probs.map((p) =>
			db.insert(contestProblems).values({
				contestId: id,
				problemId: p.problemId,
				version: p.version,
				letter: p.letter,
				color: p.color,
				divisions: p.divisions
					? p.divisions.map((d) => divisionIds.get(d)).filter((d) => d !== undefined)
					: null
			})
		),
		activityRow(db, viewer, {
			contestId: id,
			action: 'contest.duplicated',
			target: input.name,
			details: { from: source.slug }
		})
	]);
	return id;
}
