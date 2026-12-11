import { describe, expect, it } from 'vitest';
import { SYSTEM_DEFAULTS } from '../../settings.ts';
import {
	decidePublish,
	parseSlotName,
	poolsFor,
	practicePools,
	warmFor,
	publishAfterRejudge,
	rateLimitWait,
	shouldWarm,
	slotName
} from './rules.ts';

const publish = SYSTEM_DEFAULTS.publish;

describe('decidePublish', () => {
	it('follows the contest setting', () => {
		expect(decidePublish({ verdict: 'AC', forceHold: false, practice: false, publish })).toBe(true);
		expect(decidePublish({ verdict: 'PE', forceHold: false, practice: false, publish })).toBe(
			false
		);
	});
	it('always holds Judging Errors and forced holds in contests', () => {
		expect(decidePublish({ verdict: 'JE', forceHold: false, practice: false, publish })).toBe(
			false
		);
		expect(decidePublish({ verdict: 'WA', forceHold: true, practice: false, publish })).toBe(false);
	});
	it('always publishes practice', () => {
		expect(decidePublish({ verdict: 'JE', forceHold: true, practice: true, publish })).toBe(true);
	});
	it('keeps a judge-confirmed verdict published when a rejudge agrees', () => {
		const next = { verdict: 'PE', forceHold: false, practice: false, publish };
		expect(publishAfterRejudge({ verdict: 'PE', published: true }, next)).toBe(true);
		expect(publishAfterRejudge({ verdict: 'AC', published: true }, next)).toBe(false);
	});
});

describe('pools and slots', () => {
	it('clamps pool sizes to the hard maximum', () => {
		expect(poolsFor({ pools: { judge: 500, box: -3 } })).toEqual({ judge: 32, box: 0 });
	});
	it('keeps the whole pool warm unless told fewer', () => {
		const pools = { judge: 4, box: 2 };
		expect(warmFor({ warm: { judge: null, box: null, leadMinutes: 5 } }, pools)).toEqual(pools);
		expect(warmFor({ warm: { judge: 9, box: 1, leadMinutes: 5 } }, pools)).toEqual({
			judge: 4,
			box: 1
		});
	});
	it('sizes practice from the site settings', () => {
		expect(practicePools({ box: 3, warm: 5 })).toEqual({
			pools: { judge: 0, box: 3 },
			warm: { judge: 0, box: 3 }
		});
		expect(practicePools({ box: 50, warm: 0 }).pools.box).toBe(8);
	});
	it('round-trips slot names and rejects others', () => {
		expect(parseSlotName(slotName('01ABC', 'box', 3))).toEqual({
			room: '01ABC',
			lane: 'box',
			index: 3
		});
		expect(parseSlotName('x-y-judge-1')).toBeNull();
		expect(parseSlotName('practice-judge-x')).toBeNull();
	});
});

describe('timing', () => {
	it('warms from the lead time before the start until the end', () => {
		const c = { startsAt: 10 * 60_000, durationMs: 60_000, freezeAtMs: null, pauses: [] };
		const lead = 2 * 60_000;
		expect(shouldWarm(c, 7 * 60_000, lead)).toBe(false);
		expect(shouldWarm(c, 8 * 60_000, lead)).toBe(true);
		expect(shouldWarm(c, 11 * 60_000, lead)).toBe(false);
		expect(shouldWarm({ ...c, startsAt: null }, 0, lead)).toBe(false);
		// A pause keeps the pool warm and pushes the end back.
		const paused = { ...c, pauses: [{ pausedAt: 10.5 * 60_000, resumedAt: null }] };
		expect(shouldWarm(paused, 30 * 60_000, lead)).toBe(true);
	});
	it('says how long to wait under a rate limit', () => {
		const rate = { count: 1, seconds: 30 };
		expect(rateLimitWait([], rate, 1000)).toBe(0);
		expect(rateLimitWait([0], rate, 10_000)).toBe(20);
		expect(rateLimitWait([0], rate, 31_000)).toBe(0);
	});
});
