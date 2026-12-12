/**
 * Scoring (PLAN.md section 9.1): a pure function from submissions and settings to standings. The
 * contest room reruns it after every verdict, override, rejudge, clock change or unfreeze, so all
 * of those behave the same way.
 *
 * ICPC rules: rank by score (problems solved, or points), then penalty minutes, then the time of
 * the last solve. Penalty is solve minutes plus `penaltyMinutes` per counted rejected attempt
 * before the solve, plus the test box query penalty for queries before it. Tied teams share a
 * rank and the next rank skips. Permanent contests have no clock, so they rank by score, then
 * rejected attempts, then who reached their score first.
 *
 * The sample tie-breaker (section 5) comes last: among teams still tied, more problems with a
 * counted submission that passed every sample ranks higher. Only problems with the setting on
 * count it.
 *
 * Unofficial teams (section 9.6) come after every official team and rank among themselves. They
 * never take a first solve.
 */
import type { Board, BoardProblem, BoardRow, Cell } from '../board.ts';

export type ScoreTeam = {
	id: string;
	name: string;
	affiliation: string | null;
	divisionId: string | null;
	unofficial?: boolean;
};

export type ScoreProblem = BoardProblem & {
	points: number;
	queryPenaltyMinutes: number;
	sampleTieBreaker?: boolean;
};

export type ScoreSubmission = {
	id: string;
	teamId: string;
	problemId: string;
	state: string;
	verdict: string | null;
	published: boolean;
	contestTimeMs: number | null;
	afterContest: boolean;
	createdAt: number;
	/** Whether it passed every sample. Only read for problems with the sample tie-breaker. */
	samplesPassed?: boolean;
};

export type ScoreQuery = {
	teamId: string;
	problemId: string;
	contestTimeMs: number | null;
	createdAt: number;
};

export type ScoreOptions = {
	penaltyMinutes: number;
	attemptVerdicts: readonly string[];
	/** No start time: rank by attempts and wall time instead of contest minutes. */
	permanent: boolean;
	/** Contest time from which results show as pending. Null shows everything. */
	freezeAtMs: number | null;
	/** Cells (`teamId/problemId`) the reveal has shown, which the freeze no longer hides. */
	revealed?: ReadonlySet<string>;
};

type Solve = { at: number; minutes: number | null };

const when = (s: { contestTimeMs: number | null; createdAt: number }, permanent: boolean) =>
	permanent || s.contestTimeMs === null ? s.createdAt : s.contestTimeMs;

function scoreCell(
	subs: ScoreSubmission[],
	queries: ScoreQuery[],
	problem: ScoreProblem,
	o: ScoreOptions,
	revealed: boolean
): { cell: Cell; solve: Solve | null; penalty: number; samples: boolean } {
	let attempts = 0;
	let pending = 0;
	let solve: Solve | null = null;
	let samples = false;
	for (const s of subs) {
		if (s.afterContest) continue;
		const frozen =
			!revealed &&
			o.freezeAtMs !== null &&
			s.contestTimeMs !== null &&
			s.contestTimeMs >= o.freezeAtMs;
		// Held and unjudged submissions don't count toward penalties until a judge decides.
		if (frozen || s.state !== 'done' || !s.published || s.verdict === null) {
			pending++;
			continue;
		}
		if (s.samplesPassed) samples = true;
		if (s.verdict === 'AC') {
			const t = when(s, o.permanent);
			solve = { at: t, minutes: o.permanent ? null : Math.floor(t / 60_000) };
			break;
		}
		if (o.attemptVerdicts.includes(s.verdict)) attempts++;
	}
	let penalty = 0;
	if (solve) {
		if (o.permanent) penalty = attempts;
		else {
			const asked = queries.filter((q) => when(q, false) < solve!.at).length;
			penalty = solve.minutes! + attempts * o.penaltyMinutes + asked * problem.queryPenaltyMinutes;
		}
	}
	return {
		cell: {
			solved: solve !== null,
			attempts,
			// Pending after the solve can't change this cell.
			pending: solve ? 0 : pending,
			minutes: solve?.minutes ?? null,
			first: false,
			firstInDivision: false
		},
		solve,
		penalty,
		samples: samples || solve !== null
	};
}

type Scored = BoardRow & { lastSolve: number; samples: number };

const better = (a: Scored, b: Scored) =>
	b.score - a.score || a.penalty - b.penalty || a.lastSolve - b.lastSolve || b.samples - a.samples;

/** Sets `key` on sorted rows: 1, 1, 3 for ties. */
function assignRanks(rows: Scored[], key: 'rank' | 'divisionRank') {
	rows.forEach((r, i) => {
		r[key] = i > 0 && better(rows[i - 1], r) === 0 ? rows[i - 1][key] : i + 1;
	});
}

/**
 * Standings for every team. `order` breaks ties for display only: pass aliases when names are
 * masked, so the order of tied teams gives nothing away.
 */
export function score(
	input: {
		teams: ScoreTeam[];
		problems: ScoreProblem[];
		divisions: { id: string; name: string }[];
		submissions: ScoreSubmission[];
		queries: ScoreQuery[];
		order: (t: ScoreTeam) => string;
	},
	o: ScoreOptions
): Board {
	const sorted = [...input.submissions].sort(
		(a, b) =>
			when(a, o.permanent) - when(b, o.permanent) ||
			a.createdAt - b.createdAt ||
			(a.id < b.id ? -1 : 1)
	);
	const byCell = new Map<string, ScoreSubmission[]>();
	for (const s of sorted) {
		const k = `${s.teamId}/${s.problemId}`;
		const list = byCell.get(k);
		if (list) list.push(s);
		else byCell.set(k, [s]);
	}
	const queriesByCell = new Map<string, ScoreQuery[]>();
	for (const q of input.queries) {
		const k = `${q.teamId}/${q.problemId}`;
		queriesByCell.set(k, [...(queriesByCell.get(k) ?? []), q]);
	}

	const solves: { row: Scored; problemId: string; at: number }[] = [];
	const rows: Scored[] = input.teams.map((t) => {
		const row: Scored = {
			teamId: t.id,
			name: t.name,
			affiliation: t.affiliation,
			divisionId: t.divisionId,
			unofficial: !!t.unofficial,
			rank: 0,
			divisionRank: 0,
			solved: 0,
			score: 0,
			penalty: 0,
			cells: {},
			lastSolve: 0,
			samples: 0
		};
		for (const p of input.problems) {
			const subs = byCell.get(`${t.id}/${p.id}`);
			if (!subs) continue;
			const key = `${t.id}/${p.id}`;
			const r = scoreCell(subs, queriesByCell.get(key) ?? [], p, o, !!o.revealed?.has(key));
			row.cells[p.id] = r.cell;
			if (p.sampleTieBreaker && r.samples) row.samples++;
			if (!r.solve) continue;
			row.solved++;
			row.score += p.points;
			row.penalty += r.penalty;
			row.lastSolve = Math.max(row.lastSolve, r.solve.at);
			if (!t.unofficial) solves.push({ row, problemId: p.id, at: r.solve.at });
		}
		return row;
	});

	// First solves, overall and per division, among official teams. Ties share the honour.
	const firsts = new Map<string, number>();
	for (const s of solves) {
		for (const k of [s.problemId, `${s.problemId}/${s.row.divisionId}`]) {
			firsts.set(k, Math.min(firsts.get(k) ?? Infinity, s.at));
		}
	}
	for (const s of solves) {
		const cell = s.row.cells[s.problemId];
		cell.first = firsts.get(s.problemId) === s.at;
		cell.firstInDivision = firsts.get(`${s.problemId}/${s.row.divisionId}`) === s.at;
	}

	const keys = new Map(input.teams.map((t) => [t.id, input.order(t)]));
	rows.sort(
		(a, b) =>
			Number(a.unofficial) - Number(b.unofficial) ||
			better(a, b) ||
			keys.get(a.teamId)!.localeCompare(keys.get(b.teamId)!, 'en')
	);
	const groups = new Map<string, Scored[]>();
	const add = (k: string, r: Scored) => groups.set(k, [...(groups.get(k) ?? []), r]);
	for (const r of rows) add(`${r.unofficial}`, r);
	for (const list of groups.values()) assignRanks(list, 'rank');
	groups.clear();
	for (const r of rows) add(`${r.unofficial}/${r.divisionId}`, r);
	for (const list of groups.values()) assignRanks(list, 'divisionRank');

	return {
		problems: input.problems.map(({ id, letter, index, divisions }) => ({
			id,
			letter,
			index,
			divisions
		})),
		divisions: input.divisions,
		rows: rows.map(({ lastSolve: _, samples: __, ...r }) => r),
		points: input.problems.some((p) => p.points !== 1),
		permanent: o.permanent,
		frozen: o.freezeAtMs !== null
	};
}
