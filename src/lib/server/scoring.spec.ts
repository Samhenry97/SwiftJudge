import { describe, expect, it } from 'vitest';
import { score, type ScoreOptions, type ScoreProblem, type ScoreSubmission } from './scoring.ts';

const MIN = 60_000;
const problem = (id: string, points = 1, queryPenaltyMinutes = 0): ScoreProblem => ({
	id,
	letter: id.toUpperCase(),
	index: 0,
	divisions: null,
	points,
	queryPenaltyMinutes
});
const team = (id: string, divisionId: string | null = null, unofficial = false) => ({
	id,
	name: `Team ${id}`,
	affiliation: null,
	divisionId,
	unofficial
});
let n = 0;
const sub = (
	teamId: string,
	problemId: string,
	minute: number,
	verdict: string | null,
	extra: Partial<ScoreSubmission> = {}
): ScoreSubmission => ({
	id: `s${String(n++).padStart(4, '0')}`,
	teamId,
	problemId,
	state: 'done',
	verdict,
	published: true,
	contestTimeMs: minute * MIN,
	afterContest: false,
	createdAt: 1_000_000 + minute * MIN,
	...extra
});
const icpc: ScoreOptions = {
	penaltyMinutes: 20,
	attemptVerdicts: ['WA', 'PE', 'TLE', 'MLE', 'OLE', 'RE'],
	permanent: false,
	freezeAtMs: null
};
const run = (
	submissions: ScoreSubmission[],
	o: Partial<ScoreOptions> = {},
	more: { teams?: ReturnType<typeof team>[]; problems?: ScoreProblem[]; queries?: [] } = {}
) =>
	score(
		{
			teams: more.teams ?? [team('a'), team('b'), team('c')],
			problems: more.problems ?? [problem('p'), problem('q')],
			divisions: [],
			submissions,
			queries: more.queries ?? [],
			order: (t) => t.name
		},
		{ ...icpc, ...o }
	);
const row = (b: ReturnType<typeof run>, id: string) => b.rows.find((r) => r.teamId === id)!;

describe('score', () => {
	it('adds solve minutes and 20 per rejected attempt, ignoring compile errors', () => {
		const b = run([sub('a', 'p', 10, 'WA'), sub('a', 'p', 11, 'CE'), sub('a', 'p', 30, 'AC')]);
		expect(row(b, 'a')).toMatchObject({ solved: 1, penalty: 50, rank: 1 });
		expect(row(b, 'a').cells.p).toMatchObject({ solved: true, attempts: 1, minutes: 30 });
	});

	it('ranks by solved, then penalty, then last solve, and shares ranks on ties', () => {
		const b = run([
			sub('a', 'p', 10, 'AC'),
			sub('b', 'p', 5, 'AC'),
			sub('b', 'q', 90, 'AC'),
			sub('c', 'p', 10, 'AC')
		]);
		expect(b.rows.map((r) => [r.teamId, r.rank])).toEqual([
			['b', 1],
			['a', 2],
			['c', 2]
		]);
	});

	it('breaks equal penalty by the earlier last solve', () => {
		const b = run([
			sub('a', 'p', 20, 'AC'),
			sub('a', 'q', 40, 'AC'),
			sub('b', 'p', 30, 'AC'),
			sub('b', 'q', 30, 'AC')
		]);
		expect(row(b, 'b').rank).toBe(1);
		expect(row(b, 'a').rank).toBe(2);
	});

	it('shows held and unjudged submissions as pending without penalty', () => {
		const b = run([
			sub('a', 'p', 10, 'PE', { published: false }),
			sub('a', 'q', 12, null, { state: 'queued' })
		]);
		expect(row(b, 'a').cells.p).toMatchObject({ solved: false, attempts: 0, pending: 1 });
		expect(row(b, 'a').cells.q.pending).toBe(1);
		expect(row(b, 'a').penalty).toBe(0);
	});

	it('hides results from the freeze on', () => {
		const subs = [sub('a', 'p', 100, 'WA'), sub('a', 'p', 250, 'AC')];
		const frozen = run(subs, { freezeAtMs: 240 * MIN });
		expect(row(frozen, 'a').cells.p).toMatchObject({ solved: false, attempts: 1, pending: 1 });
		expect(frozen.frozen).toBe(true);
		expect(row(run(subs), 'a').cells.p.solved).toBe(true);
	});

	it('ignores submissions after the contest and after the solve', () => {
		const b = run([
			sub('a', 'p', 10, 'AC'),
			sub('a', 'p', 20, 'WA'),
			sub('a', 'q', 400, 'AC', { afterContest: true })
		]);
		expect(row(b, 'a')).toMatchObject({ solved: 1, penalty: 10 });
		expect(row(b, 'a').cells.q).toMatchObject({ solved: false, attempts: 0, pending: 0 });
	});

	it('marks first solves overall and per division', () => {
		const b = run(
			[sub('a', 'p', 10, 'AC'), sub('b', 'p', 20, 'AC'), sub('c', 'p', 10, 'AC')],
			{},
			{
				teams: [team('a', 'd1'), team('b', 'd2'), team('c', 'd1')]
			}
		);
		expect(row(b, 'a').cells.p).toMatchObject({ first: true, firstInDivision: true });
		expect(row(b, 'c').cells.p.first).toBe(true);
		expect(row(b, 'b').cells.p).toMatchObject({ first: false, firstInDivision: true });
		expect(row(b, 'b').divisionRank).toBe(1);
		expect(row(b, 'b').rank).toBe(3);
	});

	it('puts unofficial teams last, ranked among themselves, without first solves', () => {
		const b = run(
			[
				sub('u', 'p', 5, 'AC'),
				sub('u', 'q', 6, 'AC'),
				sub('v', 'p', 30, 'AC'),
				sub('a', 'p', 10, 'AC'),
				sub('b', 'p', 20, 'AC')
			],
			{},
			{ teams: [team('a', 'd1'), team('b', 'd1'), team('u', 'd1', true), team('v', null, true)] }
		);
		expect(b.rows.map((r) => [r.teamId, r.rank, r.unofficial])).toEqual([
			['a', 1, false],
			['b', 2, false],
			['u', 1, true],
			['v', 2, true]
		]);
		expect(row(b, 'u').divisionRank).toBe(1);
		expect(row(b, 'u').cells.p.first).toBe(false);
		expect(row(b, 'u').cells.q).toMatchObject({ first: false, firstInDivision: false });
		expect(row(b, 'a').cells.p).toMatchObject({ first: true, firstInDivision: true });
	});

	it('uses points when problems have them', () => {
		const b = run(
			[sub('a', 'p', 10, 'AC'), sub('b', 'q', 10, 'AC')],
			{},
			{
				problems: [problem('p', 1), problem('q', 3)]
			}
		);
		expect(b.points).toBe(true);
		expect(b.rows[0]).toMatchObject({ teamId: 'b', score: 3 });
	});

	it('adds the query penalty for test box queries before the solve', () => {
		const b = score(
			{
				teams: [team('a')],
				problems: [problem('p', 1, 5)],
				divisions: [],
				submissions: [sub('a', 'p', 30, 'AC')],
				queries: [
					{ teamId: 'a', problemId: 'p', contestTimeMs: 5 * MIN, createdAt: 0 },
					{ teamId: 'a', problemId: 'p', contestTimeMs: 40 * MIN, createdAt: 0 }
				],
				order: (t) => t.name
			},
			icpc
		);
		expect(b.rows[0].penalty).toBe(35);
	});

	it('ranks permanent contests by attempts, then who got there first', () => {
		const b = run(
			[
				sub('a', 'p', 50, 'WA'),
				sub('a', 'p', 60, 'AC'),
				sub('b', 'p', 70, 'AC'),
				sub('c', 'p', 80, 'AC')
			].map((s) => ({ ...s, contestTimeMs: null })),
			{ permanent: true }
		);
		expect(b.rows.map((r) => [r.teamId, r.rank, r.penalty])).toEqual([
			['b', 1, 0],
			['c', 2, 0],
			['a', 3, 1]
		]);
		expect(row(b, 'b').cells.p.minutes).toBeNull();
	});
});

describe('sample tie-breaker', () => {
	const tb = (id: string): ScoreProblem => ({ ...problem(id), sampleTieBreaker: true });
	const teams = [team('a'), team('b')];
	it('ranks a team that passed the samples above an otherwise tied one', () => {
		const board = run(
			[
				sub('a', 'p', 10, 'WA', { samplesPassed: false }),
				sub('b', 'p', 12, 'WA', { samplesPassed: true })
			],
			{},
			{ teams, problems: [tb('p')] }
		);
		expect(board.rows.map((r) => [r.teamId, r.rank])).toEqual([
			['b', 1],
			['a', 2]
		]);
	});
	it('does nothing for problems without the setting', () => {
		const board = run(
			[
				sub('a', 'p', 10, 'WA', { samplesPassed: false }),
				sub('b', 'p', 12, 'WA', { samplesPassed: true })
			],
			{},
			{ teams, problems: [problem('p')] }
		);
		expect(board.rows.map((r) => r.rank)).toEqual([1, 1]);
	});
	it("doesn't count submissions hidden by the freeze", () => {
		const board = run(
			[sub('b', 'p', 70, 'WA', { samplesPassed: true })],
			{ freezeAtMs: 60 * MIN },
			{ teams, problems: [tb('p')] }
		);
		expect(board.rows.map((r) => r.rank)).toEqual([1, 1]);
	});
});

describe('reveal', () => {
	it('shows a revealed cell while the rest of the board stays frozen', () => {
		const subs = [sub('a', 'p', 70, 'AC'), sub('a', 'q', 75, 'AC'), sub('b', 'p', 80, 'WA')];
		const frozen = { freezeAtMs: 60 * MIN };
		const before = run(subs, frozen);
		expect(row(before, 'a')).toMatchObject({ solved: 0 });
		const after = run(subs, { ...frozen, revealed: new Set(['a/p']) });
		expect(row(after, 'a')).toMatchObject({ solved: 1, penalty: 70 });
		expect(row(after, 'a').cells.q).toMatchObject({ solved: false, pending: 1 });
		expect(row(after, 'b').cells.p).toMatchObject({ pending: 1, attempts: 0 });
		expect(after.frozen).toBe(true);
	});
});
