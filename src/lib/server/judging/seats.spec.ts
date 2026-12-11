import { describe, expect, it } from 'vitest';
import { takeSeat, type Seats } from './seats.ts';

const seats = (entries: [string, { exp: number; idle: boolean }][]): Seats => new Map(entries);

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
