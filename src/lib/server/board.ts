/**
 * Builds a contest's boards from D1 (PLAN.md section 9). The contest room holds the result and
 * sends each socket only what its viewer may see: staff get both boards with real names, teams
 * and the audience get the public board, masked when masking is on.
 */
import { and, desc, eq, isNull, notExists, sql } from 'drizzle-orm';
import { alias } from 'drizzle-orm/sqlite-core';
import { runBatch } from './problems.ts';
import type { Db } from './db/index.ts';
import {
	announcements,
	clarifications,
	contestProblems,
	contests,
	divisions,
	problemVersions,
	submissions,
	problemTests,
	teams,
	testboxQueries,
	testResults
} from './db/schema.ts';
import { loadPauses } from './clock.ts';
import { score, type ScoreTeam } from './scoring.ts';
import { resolveSettings, SYSTEM_DEFAULTS, type Settings } from '../settings.ts';
import { clockState, type ClockInput } from '../clock.ts';
import {
	asTeamSees,
	problemStats,
	type Board,
	type FeedAnnouncement,
	type FeedClarification,
	type FeedMessage,
	type FeedSubmission,
	type LiveMessage,
	type StaffItem
} from '../board.ts';

/**
 * Who a socket or page belongs to. Decided on the server from the session or audience token.
 * `feed` views are team pages that don't show the board: they get a `FeedMessage` instead.
 */
export type View =
	// Staff who also joined as a team (a site admin trying a contest) get their team's feed too.
	| { kind: 'staff'; teamId?: string; feed?: boolean }
	| { kind: 'team'; teamId: string; feed?: boolean }
	| { kind: 'public'; divisionId: string | null; feed?: boolean };

/** How many of its own submissions a team's feed carries, newest first. */
const FEED_SUBMISSIONS = 200;
/** How many announcements and clarifications feeds carry, newest first. */
const FEED_NOTICES = 100;
/** How many held submissions, open clarifications and judging errors staff feeds carry. */
const STAFF_ITEMS = 50;

type ClarificationRow = {
	id: string;
	teamId: string;
	problemId: string | null;
	question: string;
	answer: string | null;
	public: boolean;
	createdAt: number;
	answeredAt: number | null;
};

export type BoardState = {
	clock: ClockInput;
	settings: Settings;
	/** Real names hidden from teams and the audience right now. */
	masked: boolean;
	judge: Board;
	public: Board;
	teamNames: Map<string, string>;
	extensions: Map<string, number>;
	/** Each team's submissions, newest first, for its feed. */
	teamSubmissions: Map<string, FeedSubmission[]>;
	clarifications: ClarificationRow[];
	announcements: FeedAnnouncement[];
	/** Submissions held for a judge, and those that ended in Judging Error, newest first. */
	held: StaffItem[];
	judgeErrors: StaffItem[];
	/**
	 * Cells with results the freeze still hides from the public board, as `teamId/problemId`.
	 * Empty once the board is unfrozen. The reveal shows these one at a time.
	 */
	hiddenCells: Set<string>;
};

/** New results to score with instead of the stored ones, by submission ID, for a rejudge preview. */
export type VerdictOverrides = Map<string, { verdict: string | null; samplesPassed: boolean }>;

type TeamRow = {
	id: string;
	name: string;
	affiliation: string | null;
	alias: string | null;
	divisionId: string | null;
};

/**
 * Aliases for teams that don't have one, like `C01`, in random order so the number says nothing
 * about the team (section 9.4). Each division's prefix numbers on its own. Returns the new ones.
 */
export function newAliases(
	list: TeamRow[],
	prefixes: Map<string | null, string>,
	random: () => number = Math.random
): Map<string, string> {
	const taken = new Set(list.flatMap((t) => (t.alias ? [t.alias] : [])));
	const missing = list.filter((t) => !t.alias);
	// Fisher-Yates, so every order is equally likely.
	for (let i = missing.length - 1; i > 0; i--) {
		const j = Math.floor(random() * (i + 1));
		[missing[i], missing[j]] = [missing[j], missing[i]];
	}
	const counts = new Map<string, number>();
	for (const t of list) {
		const p = prefixes.get(t.divisionId) ?? 'T';
		counts.set(p, (counts.get(p) ?? 0) + 1);
	}
	const next = new Map<string, number>();
	const out = new Map<string, string>();
	for (const t of missing) {
		const p = prefixes.get(t.divisionId) ?? 'T';
		const width = Math.max(2, String(counts.get(p)!).length);
		let n = next.get(p) ?? 1;
		let alias = `${p}${String(n).padStart(width, '0')}`;
		while (taken.has(alias)) alias = `${p}${String(++n).padStart(width, '0')}`;
		next.set(p, n + 1);
		taken.add(alias);
		out.set(t.id, alias);
	}
	return out;
}

/**
 * Gives every team without an alias one. Two board rebuilds in the room can run this at once,
 * so the writes go in one batch, and each only lands if the team still has no alias and nobody
 * else in the contest has that alias. If another run got there first, it tries again.
 */
export async function ensureAliases(db: Db, contestId: string, tries = 3): Promise<number> {
	const [list, divs] = await Promise.all([
		db
			.select({
				id: teams.id,
				name: teams.name,
				affiliation: teams.affiliation,
				alias: teams.alias,
				divisionId: teams.divisionId
			})
			.from(teams)
			.where(eq(teams.contestId, contestId)),
		db
			.select({ id: divisions.id, prefix: divisions.aliasPrefix })
			.from(divisions)
			.where(eq(divisions.contestId, contestId))
	]);
	const prefixes = new Map<string | null, string>(
		divs.flatMap((d) => (d.prefix ? [[d.id, d.prefix] as const] : []))
	);
	const fresh = newAliases(list, prefixes);
	if (!fresh.size) return 0;
	const taken = alias(teams, 'taken');
	const results = await runBatch(
		db,
		[...fresh].map(([id, a]) =>
			db
				.update(teams)
				.set({ alias: a })
				.where(
					and(
						eq(teams.id, id),
						isNull(teams.alias),
						notExists(
							db
								.select({ one: sql`1` })
								.from(taken)
								.where(and(eq(taken.contestId, contestId), eq(taken.alias, a)))
						)
					)
				)
		)
	);
	const written = results.reduce((n, r) => n + ((r as D1Result).meta?.changes ?? 0), 0);
	if (written < fresh.size && tries > 1)
		return written + (await ensureAliases(db, contestId, tries - 1));
	return written;
}

/** Contest submissions that passed every sample test, for the sample tie-breaker. */
export async function sampleResults(db: Db, contestId: string): Promise<Set<string>> {
	const rows = await db
		.select({
			id: testResults.submissionId,
			ok: sql<number>`min(${testResults.verdict} = 'AC')`
		})
		.from(testResults)
		.innerJoin(submissions, eq(submissions.id, testResults.submissionId))
		.innerJoin(
			problemTests,
			and(
				eq(problemTests.problemId, submissions.problemId),
				eq(problemTests.version, submissions.version),
				eq(problemTests.ord, testResults.ord)
			)
		)
		.where(and(eq(submissions.contestId, contestId), eq(problemTests.isSample, true)))
		.groupBy(testResults.submissionId);
	return new Set(rows.filter((r) => Number(r.ok) === 1).map((r) => r.id));
}

/**
 * Everything the boards need, read from D1. With `overrides`, those submissions are scored with
 * the given results instead, as if they were published: the board a rejudge would make.
 */
export async function buildBoards(
	db: Db,
	contestId: string,
	overrides?: VerdictOverrides
): Promise<BoardState | null> {
	const [c] = await db.select().from(contests).where(eq(contests.id, contestId));
	if (!c) return null;
	const settings = resolveSettings(SYSTEM_DEFAULTS, c.settings, null);
	if (settings.maskNames && !overrides) await ensureAliases(db, contestId);
	const [pauses, teamList, divs, probs, subs, queries, clars, notices] = await Promise.all([
		loadPauses(db, contestId),
		db
			.select({
				id: teams.id,
				name: teams.name,
				affiliation: teams.affiliation,
				alias: teams.alias,
				divisionId: teams.divisionId,
				extensionMs: teams.extensionMs,
				unofficial: teams.unofficial
			})
			.from(teams)
			.where(eq(teams.contestId, contestId)),
		db
			.select({ id: divisions.id, name: divisions.name })
			.from(divisions)
			.where(eq(divisions.contestId, contestId))
			.orderBy(divisions.name),
		db
			.select({
				id: contestProblems.problemId,
				letter: contestProblems.letter,
				divisions: contestProblems.divisions,
				settings: problemVersions.settings
			})
			.from(contestProblems)
			.innerJoin(
				problemVersions,
				and(
					eq(problemVersions.problemId, contestProblems.problemId),
					eq(problemVersions.version, contestProblems.version)
				)
			)
			.where(eq(contestProblems.contestId, contestId))
			.orderBy(sql`length(${contestProblems.letter})`, contestProblems.letter),
		db
			.select({
				id: submissions.id,
				teamId: submissions.teamId,
				problemId: submissions.problemId,
				state: submissions.state,
				verdict: submissions.verdict,
				published: submissions.published,
				contestTimeMs: submissions.contestTimeMs,
				afterContest: submissions.afterContest,
				createdAt: submissions.createdAt
			})
			.from(submissions)
			.where(eq(submissions.contestId, contestId)),
		db
			.select({
				teamId: testboxQueries.teamId,
				problemId: testboxQueries.problemId,
				contestTimeMs: testboxQueries.contestTimeMs,
				createdAt: testboxQueries.createdAt
			})
			.from(testboxQueries)
			.where(eq(testboxQueries.contestId, contestId)),
		db
			.select({
				id: clarifications.id,
				teamId: clarifications.teamId,
				problemId: clarifications.problemId,
				question: clarifications.question,
				answer: clarifications.answer,
				public: clarifications.public,
				createdAt: clarifications.createdAt,
				answeredAt: clarifications.answeredAt
			})
			.from(clarifications)
			.where(eq(clarifications.contestId, contestId))
			.orderBy(desc(clarifications.createdAt)),
		db
			.select({ id: announcements.id, body: announcements.body, at: announcements.at })
			.from(announcements)
			.where(eq(announcements.contestId, contestId))
			.orderBy(desc(announcements.at))
			.limit(FEED_NOTICES)
	]);

	const clock: ClockInput = {
		startsAt: c.startsAt,
		durationMs: c.durationMs,
		freezeAtMs: c.freezeAtMs,
		pauses
	};
	const problems = probs.map((p, index) => {
		const s = resolveSettings(SYSTEM_DEFAULTS, c.settings, p.settings);
		return {
			id: p.id,
			letter: p.letter,
			index,
			divisions: p.divisions,
			points: s.points,
			queryPenaltyMinutes: s.testbox.queryPenaltyMinutes,
			sampleTieBreaker: s.sampleTieBreaker
		};
	});
	// The sample tie-breaker reads every sample result, so only when some problem uses it.
	const samplesOk = problems.some((p) => p.sampleTieBreaker)
		? await sampleResults(db, contestId)
		: new Set<string>();
	const masked =
		settings.maskNames &&
		c.namesShownAt === null &&
		!(settings.unmaskOnUnfreeze && c.unfrozenAt !== null);
	const real: ScoreTeam[] = teamList.map((t) => ({
		id: t.id,
		name: t.name,
		affiliation: t.affiliation,
		divisionId: t.divisionId,
		unofficial: t.unofficial
	}));
	const shown: ScoreTeam[] = masked
		? teamList.map((t) => ({
				id: t.id,
				name: t.alias ?? 'Team',
				affiliation: null,
				divisionId: t.divisionId,
				unofficial: t.unofficial
			}))
		: real;
	const common = {
		problems,
		divisions: divs,
		submissions: subs.flatMap((s) => {
			if (!s.teamId) return [];
			const o = overrides?.get(s.id);
			if (o) {
				return [{ ...s, teamId: s.teamId, state: 'done', published: true, ...o }];
			}
			return [{ ...s, teamId: s.teamId, samplesPassed: samplesOk.has(s.id) }];
		}),
		queries: queries.flatMap((q) => (q.teamId ? [{ ...q, teamId: q.teamId }] : []))
	};
	const options = {
		penaltyMinutes: settings.penaltyMinutes,
		attemptVerdicts: settings.attemptVerdicts,
		permanent: c.startsAt === null
	};
	const judge = score(
		{ ...common, teams: real, order: (t) => t.name },
		{ ...options, freezeAtMs: null }
	);
	const freezes = c.freezeAtMs !== null && c.unfrozenAt === null && c.startsAt !== null;
	const revealed = new Set(freezes ? (c.reveal?.cells ?? []) : []);
	const pub = score(
		{ ...common, teams: shown, order: (t) => t.name },
		{ ...options, freezeAtMs: freezes ? c.freezeAtMs : null, revealed }
	);
	if (freezes && c.reveal) {
		const [teamId, problemId] = c.reveal.last?.split('/') ?? [];
		pub.reveal = { last: teamId && problemId ? { teamId, problemId } : null };
	}
	const hiddenCells = new Set<string>();
	if (freezes) {
		for (const s of subs) {
			if (!s.teamId || s.afterContest || s.contestTimeMs === null) continue;
			if (s.contestTimeMs < c.freezeAtMs!) continue;
			const k = `${s.teamId}/${s.problemId}`;
			if (!revealed.has(k)) hiddenCells.add(k);
		}
	}
	const teamSubmissions = new Map<string, FeedSubmission[]>();
	for (const s of [...subs].sort((a, b) => (a.id < b.id ? 1 : -1))) {
		if (!s.teamId) continue;
		let list = teamSubmissions.get(s.teamId);
		if (!list) teamSubmissions.set(s.teamId, (list = []));
		if (list.length >= FEED_SUBMISSIONS) continue;
		list.push(
			asTeamSees({
				id: s.id,
				problemId: s.problemId,
				state: s.state,
				verdict: s.verdict,
				published: s.published,
				afterContest: s.afterContest,
				contestTimeMs: s.contestTimeMs,
				createdAt: s.createdAt
			})
		);
	}
	const held: StaffItem[] = [];
	const judgeErrors: StaffItem[] = [];
	for (const s of [...subs].sort((a, b) => (a.id < b.id ? 1 : -1))) {
		if (!s.teamId || s.state !== 'done') continue;
		const item = { id: s.id, problemId: s.problemId, at: s.createdAt };
		if (!s.published && held.length < STAFF_ITEMS) held.push(item);
		if (s.verdict === 'JE' && judgeErrors.length < STAFF_ITEMS) judgeErrors.push(item);
	}
	return {
		clock,
		settings,
		masked,
		judge,
		public: pub,
		teamNames: new Map(teamList.map((t) => [t.id, t.name])),
		extensions: new Map(teamList.map((t) => [t.id, t.extensionMs])),
		teamSubmissions,
		clarifications: clars,
		announcements: notices,
		held,
		judgeErrors,
		hiddenCells
	};
}

/**
 * The reveal's next cell (section 9.2): the lowest team on the public board that still has hidden
 * results, and its first such problem. Unofficial teams sit at the bottom, so they go first. Null
 * when nothing is hidden.
 */
export function nextRevealCell(state: BoardState): string | null {
	const rows = state.public.rows;
	for (let i = rows.length - 1; i >= 0; i--) {
		for (const p of state.public.problems) {
			const k = `${rows[i].teamId}/${p.id}`;
			if (state.hiddenCells.has(k)) return k;
		}
	}
	return null;
}

/** Clarifications one team may see. Answers sent to everyone never say who asked. */
function clarificationsFor(rows: ClarificationRow[], teamId: string): FeedClarification[] {
	const out: FeedClarification[] = [];
	for (const c of rows) {
		const mine = c.teamId === teamId;
		if (!mine && !(c.public && c.answer !== null)) continue;
		out.push({
			id: c.id,
			problemId: c.problemId,
			question: c.question,
			answer: c.answer,
			public: c.public,
			mine,
			createdAt: c.createdAt,
			answeredAt: c.answeredAt
		});
		if (out.length >= FEED_NOTICES) break;
	}
	return out;
}

/** The feed for team pages: the clock, notices, and for a team its own results. */
export function feedFor(state: BoardState, view: View, now = Date.now()): FeedMessage {
	const clock = clockState(state.clock, now);
	const stats = problemStats(state.public);
	if (view.kind === 'public') return { type: 'feed', clock, announcements: [], stats };
	const msg: FeedMessage = { type: 'feed', clock, announcements: state.announcements, stats };
	if (view.kind === 'staff') {
		const open = state.clarifications.filter((c) => c.answer === null).length;
		const answered = Math.max(0, ...state.clarifications.map((c) => c.answeredAt ?? 0));
		msg.staff = {
			openClarifications: open,
			clarifications: `${state.clarifications.length}:${open}:${answered}`,
			held: state.held,
			open: state.clarifications
				.filter((c) => c.answer === null)
				.slice(0, STAFF_ITEMS)
				.map((c) => ({ id: c.id, problemId: c.problemId, at: c.createdAt })),
			errors: state.judgeErrors
		};
	}
	if (view.teamId) {
		msg.team = {
			id: view.teamId,
			extensionMs: state.extensions.get(view.teamId) ?? 0,
			submissions: state.teamSubmissions.get(view.teamId) ?? [],
			clarifications: clarificationsFor(state.clarifications, view.teamId)
		};
	}
	return msg;
}

/**
 * The public board as teams and the audience see it. With `showUnofficial` off, unofficial teams
 * are left out, except a team's own row.
 */
function publicBoard(state: BoardState, selfTeamId: string | null = null): Board {
	if (state.settings.showUnofficial) return state.public;
	return {
		...state.public,
		rows: state.public.rows.filter((r) => !r.unofficial || r.teamId === selfTeamId)
	};
}

/** Only the rows and problems a division's board shows. */
function forDivision(board: Board, divisionId: string | null): Board {
	if (!divisionId) return board;
	return {
		...board,
		problems: board.problems.filter((p) => !p.divisions || p.divisions.includes(divisionId)),
		divisions: board.divisions.filter((d) => d.id === divisionId),
		rows: board.rows.filter((r) => r.divisionId === divisionId)
	};
}

/** What one viewer may see. Real names only reach staff, and a team's own name its team. */
export function messageFor(state: BoardState, view: View, now = Date.now()): LiveMessage {
	const clock = clockState(state.clock, now);
	if (view.kind === 'staff') {
		return { type: 'board', board: publicBoard(state), judgeBoard: state.judge, clock };
	}
	if (view.kind === 'team') {
		const name = state.teamNames.get(view.teamId);
		return {
			type: 'board',
			board: publicBoard(state, view.teamId),
			clock,
			self: name === undefined ? undefined : { teamId: view.teamId, name }
		};
	}
	return { type: 'board', board: forDivision(publicBoard(state), view.divisionId), clock };
}

/** The team whose own submissions a view follows, if any. */
export const viewTeam = (view: View | undefined) =>
	view && view.kind !== 'public' ? (view.teamId ?? null) : null;

/** What a socket gets: the board, or for team pages the feed. */
export const outgoing = (state: BoardState, view: View, now = Date.now()) =>
	view.feed ? feedFor(state, view, now) : messageFor(state, view, now);
