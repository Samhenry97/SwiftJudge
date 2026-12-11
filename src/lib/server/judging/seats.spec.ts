import { describe, expect, it } from 'vitest';
import { capOf, DEFAULT_FLEET_CONFIG, overCap, takeSeat, type Seats } from './seats.ts';

const seats = (entries: [string, { exp: number; idle: boolean; since?: number }][]): Seats =>
	new Map(entries);

describe('takeSeat', () => {
	it('gives seats until the fleet is full', () => {
		const s = seats([]);
		expect(takeSeat(s, 'a', 1, false, 0).ok).toBe(true);
		expect(takeSeat(s, 'b', 1, false, 0).ok).toBe(false);
	});
	it("doesn't let a warm start take anyone's seat", () => {
		const s = seats([['a', { exp: 10, idle: true }]]);
		expect(takeSeat(s, 'b', 1, false, 0)).toEqual({ ok: false, evicted: null });
	});
	it('lets work take an idle seat, oldest heartbeat first', () => {
		const s = seats([
			['a', { exp: 20, idle: true }],
			['b', { exp: 10, idle: true }],
			['c', { exp: 5, idle: false }]
		]);
		expect(takeSeat(s, 'd', 3, true, 0)).toEqual({ ok: true, evicted: 'b' });
		expect([...s.keys()].sort()).toEqual(['a', 'c', 'd']);
		expect(s.get('d')?.idle).toBe(false);
	});
	it("never takes a busy slot's seat", () => {
		const s = seats([['a', { exp: 10, idle: false }]]);
		expect(takeSeat(s, 'b', 1, true, 0)).toEqual({ ok: false, evicted: null });
	});
	it('keeps a heartbeat idle, and marks a seat busy when work arrives', () => {
		const s = seats([['a', { exp: 10, idle: true }]]);
		takeSeat(s, 'a', 1, false, 0);
		expect(s.get('a')?.idle).toBe(true);
		takeSeat(s, 'a', 1, true, 0);
		expect(s.get('a')?.idle).toBe(false);
	});
});

describe('the site cap', () => {
	it('stays under the ceiling from wrangler.jsonc', () => {
		expect(capOf(DEFAULT_FLEET_CONFIG, 4)).toBe(4);
		expect(capOf({ ...DEFAULT_FLEET_CONFIG, cap: 2 }, 4)).toBe(2);
		expect(capOf({ ...DEFAULT_FLEET_CONFIG, cap: 10 }, 4)).toBe(4);
		expect(capOf({ ...DEFAULT_FLEET_CONFIG, cap: 0 }, 4)).toBe(0);
	});
	it('frees idle seats first, then the busy seat that started last', () => {
		const s = seats([
			['busyOld', { exp: 9, idle: false, since: 1 }],
			['busyNew', { exp: 9, idle: false, since: 5 }],
			['idleA', { exp: 20, idle: true }],
			['idleB', { exp: 10, idle: true }]
		]);
		expect(overCap(s, 4)).toEqual([]);
		expect(overCap(s, 2)).toEqual(['idleB', 'idleA']);
		expect(overCap(s, 1)).toEqual(['idleB', 'idleA', 'busyNew']);
		expect(overCap(s, 0)).toHaveLength(4);
	});
	it('remembers when a seat was taken', () => {
		const s = seats([]);
		takeSeat(s, 'a', 1, false, 7);
		takeSeat(s, 'a', 1, true, 50);
		expect(s.get('a')?.since).toBe(7);
	});
});
