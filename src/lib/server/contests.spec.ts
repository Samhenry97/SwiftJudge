import { describe, expect, it } from 'vitest';
import { copyWouldLeak } from './contests.ts';

const HOUR = 3_600_000;
const now = 100 * HOUR;
const clock = (startsAt: number | null, durationMs: number | null = 5 * HOUR) => ({
	startsAt,
	durationMs,
	freezeAtMs: null,
	pauses: []
});
const priv = { visibility: 'private', state: 'setup' } as const;
const open = { visibility: 'open', state: 'setup' } as const;

describe('copyWouldLeak', () => {
	it('blocks an open copy of a private contest that is coming up or running', () => {
		expect(copyWouldLeak(priv, clock(now + HOUR), now)).toBe(true);
		expect(copyWouldLeak(priv, clock(now - HOUR), now)).toBe(true);
		expect(copyWouldLeak(priv, clock(null, null), now)).toBe(true);
	});

	it('allows it once the contest is over or closed', () => {
		expect(copyWouldLeak(priv, clock(now - 6 * HOUR), now)).toBe(false);
		expect(copyWouldLeak({ ...priv, state: 'closed' }, clock(now + HOUR), now)).toBe(false);
	});

	it('counts pauses toward the end', () => {
		const paused = {
			...clock(now - 6 * HOUR),
			pauses: [{ pausedAt: now - 5 * HOUR, resumedAt: null }]
		};
		expect(copyWouldLeak(priv, paused, now)).toBe(true);
	});

	it('allows an open contest whose problems are already out', () => {
		expect(copyWouldLeak(open, clock(null, null), now)).toBe(false);
		expect(copyWouldLeak(open, clock(now - HOUR), now)).toBe(false);
		expect(copyWouldLeak(open, clock(now + HOUR), now)).toBe(true);
	});
});
