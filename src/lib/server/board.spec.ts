import { describe, expect, it } from 'vitest';
import { feedFor, messageFor, newAliases, outgoing, type BoardState } from './board.ts';
import { SYSTEM_DEFAULTS } from '../settings.ts';

const team = (id: string, divisionId: string | null = null, alias: string | null = null) => ({
	id,
	name: `Team ${id}`,
	affiliation: null,
	alias,
	divisionId
});

describe('newAliases', () => {
	it('numbers each division prefix on its own', () => {
		const out = newAliases(
			[team('a', 'h'), team('b', 'c'), team('c', 'h')],
			new Map([
				['h', 'H'],
				['c', 'C']
			])
		);
		expect([...out.values()].sort()).toEqual(['C01', 'H01', 'H02']);
	});
	it('keeps existing aliases and skips taken ones', () => {
		const out = newAliases([team('a', null, 'T01'), team('b')], new Map());
		expect(out).toEqual(new Map([['b', 'T02']]));
	});
	it("doesn't follow the order teams were added", () => {
		const list = Array.from({ length: 20 }, (_, i) => team(`t${i}`));
		const out = newAliases(list, new Map(), () => 0);
		expect(out.get('t0')).not.toBe('T01');
		expect(out.get('t1')).toBe('T01');
	});
	it('widens numbers past 99 teams', () => {
		const list = Array.from({ length: 120 }, (_, i) => team(`t${i}`));
		expect([...newAliases(list, new Map()).values()]).toContain('T001');
	});
});

describe('feedFor', () => {
	const empty = {
		problems: [],
		divisions: [],
		rows: [],
		points: false,
		permanent: false,
		frozen: false
	};
	const state = (): BoardState => ({
		clock: { startsAt: 0, durationMs: 1000, freezeAtMs: null, pauses: [] },
		settings: SYSTEM_DEFAULTS,
		masked: true,
		judge: empty,
		public: empty,
		teamNames: new Map([
			['a', 'Real A'],
			['b', 'Real B']
		]),
		extensions: new Map([['a', 5000]]),
		hiddenCells: new Set(),
		teamSubmissions: new Map([
			[
				'a',
				[
					{
						id: 's1',
						problemId: 'p',
						state: 'done',
						verdict: 'WA',
						afterContest: false,
						contestTimeMs: 1,
						createdAt: 1
					}
				]
			]
		]),
		clarifications: [
			{
				id: 'c3',
				teamId: 'b',
				problemId: null,
				question: 'b private',
				answer: 'no',
				public: false,
				createdAt: 3,
				answeredAt: 4
			},
			{
				id: 'c2',
				teamId: 'b',
				problemId: null,
				question: 'b public',
				answer: 'yes',
				public: true,
				createdAt: 2,
				answeredAt: 3
			},
			{
				id: 'c1',
				teamId: 'a',
				problemId: 'p',
				question: 'a open',
				answer: null,
				public: false,
				createdAt: 1,
				answeredAt: null
			}
		],
		announcements: [{ id: 'n1', body: 'Hi', at: 1 }],
		held: [{ id: 's9', problemId: 'p', at: 1 }],
		judgeErrors: [{ id: 's8', problemId: 'p', at: 1 }]
	});

	it("gives a team its own results and others' public answers, never who asked", () => {
		const msg = feedFor(state(), { kind: 'team', teamId: 'a', feed: true }, 10);
		expect(msg.team?.submissions.map((s) => s.id)).toEqual(['s1']);
		expect(msg.team?.extensionMs).toBe(5000);
		expect(msg.team?.clarifications.map((c) => [c.id, c.mine])).toEqual([
			['c2', false],
			['c1', true]
		]);
		expect(JSON.stringify(msg)).not.toMatch(/Real|"b"/);
	});
	it('gives staff the held queue, open questions and judging errors, and teams none of it', () => {
		const staff = feedFor(state(), { kind: 'staff', feed: true }, 10);
		expect(staff.staff?.held.map((h) => h.id)).toEqual(['s9']);
		expect(staff.staff?.open.map((c) => c.id)).toEqual(['c1']);
		expect(staff.staff?.errors.map((h) => h.id)).toEqual(['s8']);
		const team = feedFor(state(), { kind: 'team', teamId: 'a', feed: true }, 10);
		expect(team.staff).toBeUndefined();
		expect(JSON.stringify(team)).not.toMatch(/s9|s8/);
	});
	it('gives staff on a team both their own results and the staff part', () => {
		const msg = feedFor(state(), { kind: 'staff', teamId: 'a', feed: true }, 10);
		expect(msg.team?.submissions.map((s) => s.id)).toEqual(['s1']);
		expect(msg.staff?.held.map((h) => h.id)).toEqual(['s9']);
		expect(feedFor(state(), { kind: 'staff', feed: true }, 10).team).toBeUndefined();
	});
	it('gives the audience only the clock', () => {
		const msg = feedFor(state(), { kind: 'public', divisionId: null, feed: true }, 10);
		expect(msg).toEqual({ type: 'feed', clock: msg.clock, announcements: [], stats: {} });
	});
	it('counts solves and tries from the public board, so the freeze holds', () => {
		const cell = (solved: boolean, attempts: number, pending = 0) => ({
			solved,
			attempts,
			pending,
			minutes: null,
			first: false,
			firstInDivision: false
		});
		const row = (teamId: string, cells: Record<string, ReturnType<typeof cell>>) => ({
			teamId,
			name: teamId,
			affiliation: null,
			divisionId: null,
			unofficial: teamId === 'u',
			rank: 1,
			divisionRank: 1,
			solved: 0,
			score: 0,
			penalty: 0,
			cells
		});
		const s = state();
		s.public = {
			...s.public,
			rows: [
				row('a', { p1: cell(true, 2), p2: cell(false, 1) }),
				row('b', { p1: cell(false, 3), p2: cell(false, 0, 1) }),
				row('u', { p1: cell(true, 0), p2: cell(true, 0) })
			]
		};
		s.judge = { ...s.public, rows: [row('b', { p2: cell(true, 0) })] };
		const msg = feedFor(s, { kind: 'team', teamId: 'a', feed: true }, 10);
		expect(msg.stats).toEqual({ p1: { solved: 1, tried: 2 }, p2: { solved: 0, tried: 1 } });
	});
	it('leaves out unofficial teams when the setting is off, except a team its own row', () => {
		const row = (teamId: string, unofficial: boolean) => ({
			teamId,
			name: teamId,
			affiliation: null,
			divisionId: null,
			unofficial,
			rank: 1,
			divisionRank: 1,
			solved: 0,
			score: 0,
			penalty: 0,
			cells: {}
		});
		const s = state();
		s.public = { ...s.public, rows: [row('a', false), row('u', true), row('w', true)] };
		s.judge = s.public;
		const ids = (b: { rows: { teamId: string }[] }) => b.rows.map((r) => r.teamId);
		expect(ids(messageFor(s, { kind: 'public', divisionId: null }, 10).board)).toEqual([
			'a',
			'u',
			'w'
		]);
		s.settings = { ...SYSTEM_DEFAULTS, showUnofficial: false };
		expect(ids(messageFor(s, { kind: 'public', divisionId: null }, 10).board)).toEqual(['a']);
		expect(ids(messageFor(s, { kind: 'team', teamId: 'u' }, 10).board)).toEqual(['a', 'u']);
		const staff = messageFor(s, { kind: 'staff' }, 10);
		expect(ids(staff.board)).toEqual(['a']);
		expect(ids(staff.judgeBoard!)).toEqual(['a', 'u', 'w']);
	});
	it('gives staff a count that changes when a question is answered', () => {
		const s = state();
		const before = feedFor(s, { kind: 'staff', feed: true }, 10).staff!;
		expect(before.openClarifications).toBe(1);
		s.clarifications[2] = { ...s.clarifications[2], answer: 'ok', answeredAt: 9 };
		const after = feedFor(s, { kind: 'staff', feed: true }, 10).staff!;
		expect(after.openClarifications).toBe(0);
		expect(after.clarifications).not.toBe(before.clarifications);
	});
	it('sends board views the board and feed views the feed', () => {
		expect(outgoing(state(), { kind: 'team', teamId: 'a' }).type).toBe('board');
		expect(outgoing(state(), { kind: 'team', teamId: 'a', feed: true }).type).toBe('feed');
	});
});
