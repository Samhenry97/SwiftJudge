import { describe, expect, it } from 'vitest';
import { closedReason, problemsOpen } from './team.ts';

const clock = (startsAt: number | null, paused = false) => ({
	startsAt,
	durationMs: 1000,
	freezeAtMs: null,
	pauses: paused ? [{ pausedAt: startsAt! + 10, resumedAt: null }] : []
});

describe('problemsOpen', () => {
	it('opens at the start', () => {
		const open = { visibility: 'private' as const };
		expect(problemsOpen(open, clock(100), 99)).toBe(false);
		expect(problemsOpen(open, clock(100), 100)).toBe(true);
		expect(problemsOpen(open, clock(100), 5000)).toBe(true);
	});
	it('keeps a private contest with no start shut, and a permanent open one open', () => {
		expect(problemsOpen({ visibility: 'private' }, clock(null), 0)).toBe(false);
		expect(problemsOpen({ visibility: 'open' }, clock(null), 0)).toBe(true);
	});
});

describe('closedReason', () => {
	const c = { visibility: 'private' as const, state: 'ready' as const };
	it('refuses before the start, while paused and once closed', () => {
		expect(closedReason(c, clock(100), 50)).toMatch(/started/);
		expect(closedReason(c, clock(100, true), 200)).toMatch(/paused/);
		expect(closedReason({ ...c, state: 'closed' }, clock(100), 200)).toMatch(/closed/);
	});
	it('allows work during and after the contest', () => {
		expect(closedReason(c, clock(100), 200)).toBeNull();
		expect(closedReason(c, clock(100), 99999)).toBeNull();
	});
});
