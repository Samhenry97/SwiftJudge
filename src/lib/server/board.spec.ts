import { describe, expect, it } from 'vitest';
import { feedFor, newAliases, outgoing, type BoardState } from './board.ts';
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
		announcements: [{ id: 'n1', body: 'Hi', at: 1 }]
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
	it('gives the audience only the clock', () => {
		const msg = feedFor(state(), { kind: 'public', divisionId: null, feed: true }, 10);
		expect(msg).toEqual({ type: 'feed', clock: msg.clock, announcements: [] });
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
