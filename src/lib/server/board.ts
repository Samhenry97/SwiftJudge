/**
 * Builds a contest's boards from D1 (PLAN.md section 9). The contest room holds the result and
 * sends each socket only what its viewer may see: staff get both boards with real names, teams
 * and the audience get the public board, masked when masking is on.
 */
import { and, eq, isNull } from 'drizzle-orm';
import type { Db } from './db/index.ts';
import {
	contestProblems,
	contests,
	divisions,
	problemVersions,
	submissions,
	teams,
	testboxQueries
} from './db/schema.ts';
import { loadPauses } from './clock.ts';
import { score, type ScoreTeam } from './scoring.ts';
import { resolveSettings, SYSTEM_DEFAULTS, type Settings } from '../settings.ts';
import { clockState, type ClockInput } from '../clock.ts';
import type { Board, LiveMessage } from '../board.ts';

/** Who a socket or page belongs to. Decided on the server from the session or audience token. */
export type View =
	| { kind: 'staff' }
	| { kind: 'team'; teamId: string }
	| { kind: 'public'; divisionId: string | null };

export type BoardState = {
	clock: ClockInput;
	settings: Settings;
	/** Real names hidden from teams and the audience right now. */
	masked: boolean;
	judge: Board;
	public: Board;
	teamNames: Map<string, string>;
};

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

/** Gives every team without an alias one. Run only inside the contest room, one at a time. */
export async function ensureAliases(db: Db, contestId: string) {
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
	for (const [id, alias] of fresh) {
		await db
			.update(teams)
			.set({ alias })
			.where(and(eq(teams.id, id), isNull(teams.alias)));
	}
	return fresh.size;
}

/** Everything the boards need, read from D1. */
export async function buildBoards(db: Db, contestId: string): Promise<BoardState | null> {
	const [c] = await db.select().from(contests).where(eq(contests.id, contestId));
	if (!c) return null;
	const settings = resolveSettings(SYSTEM_DEFAULTS, c.settings, null);
	if (settings.maskNames) await ensureAliases(db, contestId);
	const [pauses, teamList, divs, probs, subs, queries] = await Promise.all([
		loadPauses(db, contestId),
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
			.select({ id: divisions.id, name: divisions.name })
			.from(divisions)
			.where(eq(divisions.contestId, contestId))
			.orderBy(divisions.name),
		db
			.select({
				id: contestProblems.problemId,
				letter: contestProblems.letter,
				color: contestProblems.color,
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
			.orderBy(contestProblems.letter),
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
			.where(eq(testboxQueries.contestId, contestId))
	]);

	const clock: ClockInput = {
		startsAt: c.startsAt,
		durationMs: c.durationMs,
		freezeAtMs: c.freezeAtMs,
		pauses
	};
	const problems = probs.map((p) => {
		const s = resolveSettings(SYSTEM_DEFAULTS, c.settings, p.settings);
		return {
			id: p.id,
			letter: p.letter,
			color: p.color,
			divisions: p.divisions,
			points: s.points,
			queryPenaltyMinutes: s.testbox.queryPenaltyMinutes
		};
	});
	const masked =
		settings.maskNames &&
		c.namesShownAt === null &&
		!(settings.unmaskOnUnfreeze && c.unfrozenAt !== null);
	const real: ScoreTeam[] = teamList.map((t) => ({
		id: t.id,
		name: t.name,
		affiliation: t.affiliation,
		divisionId: t.divisionId
	}));
	const shown: ScoreTeam[] = masked
		? teamList.map((t) => ({
				id: t.id,
				name: t.alias ?? 'Team',
				affiliation: null,
				divisionId: t.divisionId
			}))
		: real;
	const common = {
		problems,
		divisions: divs,
		submissions: subs.flatMap((s) => (s.teamId ? [{ ...s, teamId: s.teamId }] : [])),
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
	const pub = score(
		{ ...common, teams: shown, order: (t) => t.name },
		{ ...options, freezeAtMs: freezes ? c.freezeAtMs : null }
	);
	return {
		clock,
		settings,
		masked,
		judge,
		public: pub,
		teamNames: new Map(teamList.map((t) => [t.id, t.name]))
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
		return { type: 'board', board: state.public, judgeBoard: state.judge, clock };
	}
	if (view.kind === 'team') {
		const name = state.teamNames.get(view.teamId);
		return {
			type: 'board',
			board: state.public,
			clock,
			self: name === undefined ? undefined : { teamId: view.teamId, name }
		};
	}
	return { type: 'board', board: forDivision(state.public, view.divisionId), clock };
}
