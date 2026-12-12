import { describe, expect, it } from 'vitest';
import { score, type ScoreProblem, type ScoreSubmission } from './scoring.ts';
import { nextRevealCell, type BoardState } from './board.ts';
import { balloonSolves, solvesKey } from './balloons.ts';
import { boardDiff } from './rejudge-board.ts';
import { staleness } from './problemset.ts';
import { csvLine, standingsCsv, type Standings } from './exports.ts';
import { SYSTEM_DEFAULTS } from '../settings.ts';

const MIN = 60_000;
const problem = (id: string, index = 0): ScoreProblem => ({
	id,
	letter: id.toUpperCase(),
	index,
	divisions: null,
	points: 1,
	queryPenaltyMinutes: 0
});
const team = (id: string, unofficial = false) => ({
	id,
	name: `Team ${id}`,
	affiliation: `School ${id}`,
	divisionId: null,
	unofficial
});
let n = 0;
const sub = (
	teamId: string,
	problemId: string,
	minute: number,
	verdict: string
): ScoreSubmission => ({
	id: `s${n++}`,
	teamId,
	problemId,
	state: 'done',
	verdict,
	published: true,
	contestTimeMs: minute * MIN,
	afterContest: false,
	createdAt: minute * MIN
});
const teams = [team('a'), team('b'), team('c'), team('u', true)];
const problems = [problem('p', 0), problem('q', 1)];

function boardsOf(subs: ScoreSubmission[], freezeAtMs: number | null, hidden: string[] = []) {
	const opts = { penaltyMinutes: 20, attemptVerdicts: ['WA'], permanent: false };
	const input = {
		teams,
		problems,
		divisions: [],
		submissions: subs,
		queries: [],
		order: (t: { name: string }) => t.name
	};
	return {
		judge: score(input, { ...opts, freezeAtMs: null }),
		public: score(input, { ...opts, freezeAtMs }),
		hiddenCells: new Set(hidden),
		settings: SYSTEM_DEFAULTS
	} as unknown as BoardState;
}

describe('nextRevealCell', () => {
	it('starts with the lowest team, unofficial ones first, and its first hidden problem', () => {
		const subs = [sub('a', 'p', 10, 'AC'), sub('b', 'q', 70, 'AC'), sub('u', 'p', 75, 'AC')];
		const state = boardsOf(subs, 60 * MIN, ['b/q', 'u/p']);
		expect(nextRevealCell(state)).toBe('u/p');
		state.hiddenCells.delete('u/p');
		expect(nextRevealCell(state)).toBe('b/q');
		state.hiddenCells.clear();
		expect(nextRevealCell(state)).toBeNull();
	});

	it('takes problems left to right within a team', () => {
		const state = boardsOf([], 60 * MIN, ['c/q', 'c/p']);
		expect(nextRevealCell(state)).toBe('c/p');
	});
});

describe('balloonSolves', () => {
	const subs = [
		sub('a', 'p', 10, 'AC'),
		sub('b', 'p', 20, 'AC'),
		sub('u', 'p', 5, 'AC'),
		sub('b', 'q', 70, 'AC')
	];

	it('skips unofficial teams and marks the first official solve', () => {
		const solves = balloonSolves(boardsOf(subs, 60 * MIN));
		expect(solves).toContainEqual({ teamId: 'a', problemId: 'p', first: true });
		expect(solves).toContainEqual({ teamId: 'b', problemId: 'p', first: false });
		expect(solves.some((s) => s.teamId === 'u')).toBe(false);
	});

	it('keeps balloons coming in the freeze by default, and holds them when told to', () => {
		expect(balloonSolves(boardsOf(subs, 60 * MIN)).some((s) => s.problemId === 'q')).toBe(true);
		const held = boardsOf(subs, 60 * MIN);
		held.settings = { ...SYSTEM_DEFAULTS, balloonsDuringFreeze: false };
		expect(balloonSolves(held).some((s) => s.problemId === 'q')).toBe(false);
	});

	it('gives the same key for the same solves in any order', () => {
		const s = balloonSolves(boardsOf(subs, null));
		expect(solvesKey([...s].reverse())).toBe(solvesKey(s));
	});
});

describe('boardDiff', () => {
	it('lists only teams whose place, solves or penalty move', () => {
		const before = boardsOf([sub('a', 'p', 10, 'AC'), sub('b', 'p', 20, 'WA')], null).judge;
		const after = boardsOf([sub('a', 'p', 10, 'AC'), sub('b', 'p', 20, 'AC')], null).judge;
		const d = boardDiff(before, after);
		// b solves, and c, which shared second with b, drops to third. a doesn't move.
		expect(d.map((m) => m.teamId)).toEqual(['b', 'c']);
		expect(d[0]).toMatchObject({ rank: [2, 2], score: [0, 1], penalty: [0, 20] });
		expect(d[1]).toMatchObject({ rank: [2, 3], score: [0, 0] });
	});
});

describe('staleness', () => {
	const p = (problemId: string, letter: string, version = 1, updatedAt: number | null = 5) => ({
		problemId,
		letter,
		version,
		updatedAt
	});
	it('is empty when nothing changed', () => {
		expect(staleness([p('x', 'A')], [p('x', 'A')])).toEqual([]);
	});
	it('names added, removed, edited and moved problems', () => {
		expect(
			staleness([p('x', 'A'), p('y', 'B'), p('z', 'C')], [p('x', 'A', 2), p('y', 'C'), p('w', 'D')])
		).toEqual(['A changed', 'B is now C', 'D added', 'C removed']);
		expect(staleness([p('x', 'A')], [p('x', 'A', 1, 9)])).toEqual(['A changed']);
	});
});

describe('standings CSV', () => {
	it('quotes commas and quotes, and defuses formulas', () => {
		expect(csvLine(['a,b', 'say "hi"', '=SUM(A1)', 3])).toBe('"a,b","say ""hi""",\'=SUM(A1),3\r\n');
	});

	it('marks unofficial teams and masks names when asked', () => {
		const judge = boardsOf([sub('a', 'p', 10, 'AC'), sub('u', 'p', 5, 'AC')], null).judge;
		const s: Standings = {
			board: judge,
			divisions: [],
			teams: new Map(
				teams.map((t) => [t.id, { ...t, alias: `T${t.id}`, seat: null, divisionId: null }])
			)
		};
		const plain = standingsCsv(s, null, false).split('\r\n');
		expect(plain[0]).toBe(
			'﻿Place,Team,Affiliation,Unofficial,Solved,Penalty,P time,P tries,Q time,Q tries'
		);
		expect(plain[1]).toBe('1,Team a,School a,,1,10,10,1,,');
		expect(plain.find((l) => l.includes('Team u'))).toContain(',yes,');
		const masked = standingsCsv(s, null, true);
		expect(masked).not.toContain('Team a');
		expect(masked).not.toContain('School');
		expect(masked).toContain('Ta');
	});
});
