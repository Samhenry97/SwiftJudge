/** Contest lists, creation and copies. */
import { and, asc, desc, eq, exists, gt, inArray, lte, ne, or, sql } from 'drizzle-orm';
import type { Db } from './db/index.ts';
import {
	contestPauses,
	contestProblems,
	contestStaff,
	contests,
	divisions,
	submissions,
	teams
} from './db/schema.ts';
import { copySponsors, listSponsors } from './sponsors.ts';
import { clockState, problemsOpen, type ClockInput } from '../clock.ts';
import { activityRow } from './activity.ts';
import { clockOf } from './clock.ts';
import { randomToken, ulid } from './ids.ts';
import { offsetOf, type Paging } from './paging.ts';
import type { AccountViewer } from './session.ts';
import { slugify } from '../usernames.ts';
import { field } from './forms.ts';
import { roomStub } from './judging/stubs.ts';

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

export type ContestProgress = {
	/** The team's problems in letter order. `index` picks the letter colour. */
	problems: { letter: string; index: number; solved: boolean }[];
	/** Place on the final board, in the team's division if it has one. */
	rank: number | null;
};

/**
 * What each joined team has solved, counting only accepted verdicts the team can see and only
 * before the end, like the board. Places come from the contest rooms, and only for finished
 * contests, so the list never wakes a room for a contest that's still going.
 */
async function teamProgress(
	db: Db,
	joined: { contestId: string; id: string; divisionId: string | null }[],
	finished: Set<string>,
	env: Env | undefined
): Promise<Map<string, ContestProgress>> {
	const out = new Map<string, ContestProgress>();
	if (!joined.length) return out;
	const contestIds = joined.map((j) => j.contestId);
	const [probs, solves] = await Promise.all([
		db
			.select({
				contestId: contestProblems.contestId,
				problemId: contestProblems.problemId,
				letter: contestProblems.letter,
				divisions: contestProblems.divisions
			})
			.from(contestProblems)
			.where(inArray(contestProblems.contestId, contestIds))
			.orderBy(sql`length(${contestProblems.letter})`, asc(contestProblems.letter)),
		db
			.selectDistinct({ teamId: submissions.teamId, problemId: submissions.problemId })
			.from(submissions)
			.where(
				and(
					inArray(
						submissions.teamId,
						joined.map((j) => j.id)
					),
					eq(submissions.verdict, 'AC'),
					eq(submissions.state, 'done'),
					eq(submissions.published, true),
					eq(submissions.afterContest, false)
				)
			)
	]);
	const solved = new Set(solves.map((s) => `${s.teamId}:${s.problemId}`));
	const ranks = await Promise.all(
		joined.map((j) =>
			env && finished.has(j.contestId)
				? roomStub(env, j.contestId)
						.standing(j.contestId, j.id)
						.catch(() => null)
				: null
		)
	);
	joined.forEach((j, i) => {
		const all = probs.filter((p) => p.contestId === j.contestId);
		out.set(j.contestId, {
			problems: all
				.map((p, index) => ({ ...p, index }))
				.filter((p) => !p.divisions || (!!j.divisionId && p.divisions.includes(j.divisionId)))
				.map((p) => ({
					letter: p.letter,
					index: p.index,
					solved: solved.has(`${j.id}:${p.problemId}`)
				})),
			rank: ranks[i]
		});
	});
	return out;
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
 * ones. Each row says whether the account joined, its staff role, and some counts. With `mine`,
 * only the account's own contests, open or not.
 *
 * Rows the account joined also get `mine`: its division's problems in letter order, whether it
 * solved each, and, given `env`, its place once the contest is over and the board unfrozen.
 */
export async function contestList(
	db: Db,
	accountId: string | null,
	paging: Paging,
	now: number,
	{ mine = false, env }: { mine?: boolean; env?: Env } = {}
) {
	const open = eq(contests.visibility, 'open');
	const where = accountId
		? or(
				mine ? undefined : open,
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
							.select({ contestId: teams.contestId, id: teams.id, divisionId: teams.divisionId })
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
	const clocks = new Map(
		rows.map((c) => [
			c.id,
			clockState(
				{
					startsAt: c.startsAt,
					durationMs: c.durationMs,
					freezeAtMs: c.freezeAtMs,
					pauses: pauses.filter((p) => p.contestId === c.id)
				},
				now
			)
		])
	);
	const finished = new Set(
		rows.filter((c) => c.state === 'closed' || clocks.get(c.id)!.phase === 'over').map((c) => c.id)
	);
	const progress = await teamProgress(db, joined, finished, env);
	return {
		rows: rows.map(({ freezeAtMs, ...c }) => {
			const clock = clocks.get(c.id)!;
			const role = roles.get(c.id) ?? null;
			const early = clock.phase === 'before' && !role;
			return {
				...c,
				phase: clock.phase,
				endsAt: clock.endsAt,
				// The count would tell teams how many problems are coming, so wait for the start.
				problems: early ? null : Number(c.problems),
				joinedCount: Number(c.joinedCount),
				role,
				joined: joinedIds.has(c.id),
				mine: early ? null : (progress.get(c.id) ?? null)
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
	const [divs, probs, sponsorList] = await Promise.all([
		db.select().from(divisions).where(eq(divisions.contestId, source.id)),
		db.select().from(contestProblems).where(eq(contestProblems.contestId, source.id)),
		listSponsors(db, source.id)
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
			cover: source.cover,
			audienceToken: randomToken(),
			createdBy: viewer.account.id
		}),
		...copySponsors(db, sponsorList, id),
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

/** Pauses can push a contest's end past its planned length. Two days covers any real one. */
const PAUSE_SLACK_MS = 2 * 24 * 60 * 60 * 1000;

/**
 * A running contest this account competes in or staffs, so site pages can offer a way back.
 * Starts from the few contests running now, then checks membership through the per-contest
 * indexes, so it stays cheap enough for every page.
 */
export async function activeContest(db: Db, accountId: string, now: number) {
	const rows = await db
		.select({
			id: contests.id,
			slug: contests.slug,
			name: contests.name,
			startsAt: contests.startsAt,
			durationMs: contests.durationMs,
			freezeAtMs: contests.freezeAtMs
		})
		.from(contests)
		.where(
			and(
				ne(contests.state, 'closed'),
				lte(contests.startsAt, now),
				gt(sql`${contests.startsAt} + ${contests.durationMs}`, now - PAUSE_SLACK_MS),
				or(
					exists(
						db
							.select({ one: sql`1` })
							.from(teams)
							.where(and(eq(teams.contestId, contests.id), eq(teams.accountId, accountId)))
					),
					exists(
						db
							.select({ one: sql`1` })
							.from(contestStaff)
							.where(
								and(eq(contestStaff.contestId, contests.id), eq(contestStaff.accountId, accountId))
							)
					)
				)
			)
		)
		.orderBy(asc(contests.startsAt))
		.limit(3);
	for (const c of rows) {
		const phase = clockState(await clockOf(db, c), now).phase;
		if (phase === 'running' || phase === 'paused') return { slug: c.slug, name: c.name };
	}
	return null;
}
