import { describe, expect, it } from 'vitest';
import type { FeedMessage, FeedSubmission } from './board.ts';
import { clockState } from './clock.ts';
import { clockNotes, diffFeed, mergeSnapshot, snapshotOf } from './notes.ts';

const ctx = { base: '/c/x', letters: { p1: 'A', p2: 'B' }, manager: false };

const sub = (id: string, over: Partial<FeedSubmission> = {}): FeedSubmission => ({
	id,
	problemId: 'p1',
	state: 'done',
	verdict: 'AC',
	afterContest: false,
	contestTimeMs: 0,
	createdAt: 0,
	...over
});

const feed = (over: Partial<FeedMessage> = {}): FeedMessage => ({
	type: 'feed',
	clock: clockState({ startsAt: 0, durationMs: 3_600_000, freezeAtMs: null, pauses: [] }, 1000),
	announcements: [],
	stats: {},
	...over
});

type Team = NonNullable<FeedMessage['team']>;
const team = (
	submissions: FeedSubmission[],
	clarifications: Team['clarifications'] = []
): Team => ({
	id: 't',
	extensionMs: 0,
	submissions,
	clarifications
});

describe('diffFeed', () => {
	it('announces a verdict once, and never one still judging or held', () => {
		const before = snapshotOf(
			feed({ team: team([sub('s1', { state: 'judging', verdict: null })]) })
		);
		const after = feed({
			team: team([sub('s1'), sub('s2', { state: 'judging', verdict: null })])
		});
		const notes = diffFeed(before, after, ctx);
		expect(notes.map((n) => [n.key, n.title, n.href])).toEqual([
			['sub:s1:AC', 'Accepted on A', '/c/x/s/s1']
		]);
		expect(diffFeed(snapshotOf(after), after, ctx)).toEqual([]);
	});

	it("doesn't show a verdict twice when a stale message says it's still judging", () => {
		const judged = snapshotOf(feed({ team: team([sub('s1', { verdict: 'WA' })]) }));
		const stale = feed({ team: team([sub('s1', { state: 'judging', verdict: null })]) });
		const kept = mergeSnapshot(judged, snapshotOf(stale));
		expect(diffFeed(kept, feed({ team: team([sub('s1', { verdict: 'WA' })]) }), ctx)).toEqual([]);
	});

	it('says when a verdict changes after the team saw it', () => {
		const before = snapshotOf(feed({ team: team([sub('s1', { verdict: 'WA' })]) }));
		const [n] = diffFeed(before, feed({ team: team([sub('s1')]) }), ctx);
		expect(n.title).toBe('Verdict changed on A');
		expect(n.body).toBe("It's now Accepted.");
	});

	it('announces answers to the team and to everyone, and new announcements', () => {
		const q = {
			id: 'c1',
			problemId: 'p2',
			question: 'Is n positive?',
			answer: null as string | null,
			public: false,
			mine: true,
			createdAt: 1,
			answeredAt: null as number | null
		};
		const before = snapshotOf(feed({ team: team([], [q]) }));
		const after = feed({
			team: team([], [{ ...q, answer: 'Yes.', answeredAt: 5 }]),
			announcements: [{ id: 'n1', body: 'Problem C has a fix.', at: 5 }]
		});
		expect(diffFeed(before, after, ctx).map((n) => n.title)).toEqual([
			'Your question on B was answered',
			'Announcement'
		]);
	});

	it('tells judges about held submissions and questions, and managers about trouble', () => {
		const staff = (over: Partial<NonNullable<FeedMessage['staff']>> = {}) =>
			feed({
				staff: {
					openClarifications: 0,
					clarifications: '',
					held: [],
					open: [],
					errors: [],
					alerts: { backlogSince: null, refusedAt: null },
					...over
				}
			});
		const before = snapshotOf(staff());
		const after = staff({
			held: [
				{ id: 'h1', problemId: 'p1', at: 1 },
				{ id: 'e1', problemId: 'p2', at: 1 }
			],
			open: [{ id: 'c1', problemId: null, at: 1 }],
			errors: [{ id: 'e1', problemId: 'p2', at: 1 }],
			alerts: { backlogSince: 100, refusedAt: 200 }
		});
		expect(diffFeed(before, after, ctx).map((n) => n.key)).toEqual([
			'held:h1',
			'held:e1',
			'ask:c1'
		]);
		expect(diffFeed(before, after, { ...ctx, manager: true }).map((n) => n.key)).toEqual([
			'je:e1',
			'held:h1',
			'ask:c1',
			'backlog:100',
			'refused:200'
		]);
	});
});

describe('clockNotes', () => {
	const input = { startsAt: 0, durationMs: 60 * 60_000, freezeAtMs: 45 * 60_000, pauses: [] };

	it('gives the closest minutes-left mark only, once', () => {
		const c = clockState(input, 56 * 60_000);
		const first = clockNotes(c, 0, [], ctx);
		expect(first.notes.map((n) => n.title)).toEqual(['The scoreboard is frozen', '5 minutes left']);
		expect(clockNotes(c, 0, first.marks, ctx).notes).toEqual([]);
	});

	it('counts a team extension toward time left', () => {
		const c = clockState(input, 50 * 60_000);
		const marks = clockNotes(c, 0, [], ctx).marks;
		const extended = clockNotes(c, 20 * 60_000, marks, ctx);
		expect(extended.notes.map((n) => n.title)).toEqual(['Your team has extra time']);
	});

	it('announces a pause and the resume', () => {
		const paused = clockState(
			{ ...input, pauses: [{ pausedAt: 10_000, resumedAt: null }] },
			20_000
		);
		const p = clockNotes(paused, 0, [], ctx);
		expect(p.notes.map((n) => n.title)).toEqual(['The contest is paused']);
		const resumed = clockState(
			{ ...input, pauses: [{ pausedAt: 10_000, resumedAt: 30_000 }] },
			40_000
		);
		expect(clockNotes(resumed, 0, p.marks, ctx).notes.map((n) => n.title)).toEqual([
			'The contest is running again'
		]);
	});
});
