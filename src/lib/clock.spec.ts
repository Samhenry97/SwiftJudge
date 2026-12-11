import { describe, expect, it } from 'vitest';
import {
	clockState,
	contestTimeAt,
	countsForBoard,
	endsAtFor,
	formatClock,
	formatHm,
	inFreeze,
	type ClockInput
} from './clock.ts';

const MIN = 60_000;
const base: ClockInput = {
	startsAt: 1000 * MIN,
	durationMs: 300 * MIN,
	freezeAtMs: 240 * MIN,
	pauses: []
};
const at = (m: number) => base.startsAt! + m * MIN;

describe('contestTimeAt', () => {
	it('is null before the start and for permanent contests', () => {
		expect(contestTimeAt(base, at(-1))).toBeNull();
		expect(contestTimeAt({ ...base, startsAt: null }, at(5))).toBeNull();
	});
	it('takes out closed and open pauses', () => {
		const c = {
			...base,
			pauses: [
				{ pausedAt: at(10), resumedAt: at(15) },
				{ pausedAt: at(30), resumedAt: null }
			]
		};
		expect(contestTimeAt(c, at(12))).toBe(10 * MIN);
		expect(contestTimeAt(c, at(20))).toBe(15 * MIN);
		expect(contestTimeAt(c, at(40))).toBe(25 * MIN);
	});
});

describe('clockState', () => {
	it('counts down to the start', () => {
		const s = clockState(base, at(-5));
		expect(s.phase).toBe('before');
		expect(s.endsAt).toBe(at(300));
	});
	it('runs, freezes and ends', () => {
		expect(clockState(base, at(100))).toMatchObject({
			phase: 'running',
			elapsedMs: 100 * MIN,
			frozen: false,
			endsAt: at(300)
		});
		expect(clockState(base, at(250)).frozen).toBe(true);
		expect(clockState(base, at(301))).toMatchObject({
			phase: 'over',
			remainingMs: 0,
			elapsedMs: 300 * MIN
		});
	});
	it('stops the clock while paused and pushes the end back after', () => {
		const paused = { ...base, pauses: [{ pausedAt: at(60), resumedAt: null }] };
		expect(clockState(paused, at(90))).toMatchObject({
			phase: 'paused',
			elapsedMs: 60 * MIN,
			endsAt: null
		});
		const resumed = { ...base, pauses: [{ pausedAt: at(60), resumedAt: at(90) }] };
		expect(clockState(resumed, at(100))).toMatchObject({ phase: 'running', endsAt: at(330) });
	});
	it('has no phase but permanent without a start', () => {
		expect(clockState({ ...base, startsAt: null }, 0).phase).toBe('permanent');
	});
});

describe('board rules', () => {
	it('counts submissions up to the end plus the team extension', () => {
		expect(countsForBoard(base, 300 * MIN)).toBe(true);
		expect(countsForBoard(base, 301 * MIN)).toBe(false);
		expect(countsForBoard(base, 301 * MIN, 10 * MIN)).toBe(true);
	});
	it('freezes from the freeze time on', () => {
		expect(inFreeze(base, 239 * MIN)).toBe(false);
		expect(inFreeze(base, 240 * MIN)).toBe(true);
		expect(inFreeze({ ...base, freezeAtMs: null }, 299 * MIN)).toBe(false);
	});
	it('ends later for a team with an extension', () => {
		expect(endsAtFor(base, at(100), 10 * MIN)).toBe(at(310));
		expect(endsAtFor(base, at(-10), 10 * MIN)).toBe(at(310));
	});
});

describe('formatting', () => {
	it('formats clocks', () => {
		expect(formatClock(65_000)).toBe('1:05');
		expect(formatClock(3_909_000)).toBe('1:05:09');
		expect(formatHm(240 * MIN)).toBe('4:00');
	});
});
