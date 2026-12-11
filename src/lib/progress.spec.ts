import { describe, expect, it } from 'vitest';
import { BarPacer, MIN_BAR_MS, testShares } from './progress.ts';

describe('testShares', () => {
	it('gives bigger inputs a bigger share and ends at 1', () => {
		const s = testShares([0, 0, 100_000]);
		expect(s.at(-1)).toBe(1);
		expect(s[1] - s[0]).toBeCloseTo(s[0]);
		expect(1 - s[1]).toBeGreaterThan(s[1] * 5);
	});
});

describe('BarPacer', () => {
	const run = (steps: { to: number; ms: number }[]) => ({
		phase: 'running' as const,
		steps,
		next: 1
	});

	it('never goes backwards and reaches the end after finish', () => {
		const p = new BarPacer();
		p.update(run([{ to: 0.2, ms: 10 }]), 0);
		let last = 0;
		for (let t = 0; t <= 600; t += 16) {
			const x = p.at(t);
			expect(x).toBeGreaterThanOrEqual(last);
			last = x;
		}
		p.update(
			run([
				{ to: 0.2, ms: 10 },
				{ to: 0.5, ms: 10 }
			]),
			600
		);
		p.finish(700);
		for (let t = 700; t <= 700 + MIN_BAR_MS * 2; t += 16) {
			const x = p.at(t);
			expect(x).toBeGreaterThanOrEqual(last - 1e-9);
			last = x;
		}
		expect(p.settled(700 + MIN_BAR_MS * 2)).toBe(true);
		expect(p.at(700 + MIN_BAR_MS * 2)).toBe(1);
	});

	it('takes longer over a big share than a small one', () => {
		const p = new BarPacer();
		p.update(
			run([
				{ to: 0.1, ms: 5 },
				{ to: 1, ms: 5 }
			]),
			0
		);
		const small = 0.1 * MIN_BAR_MS;
		expect(p.at(small - 1)).toBeLessThan(0.1);
		expect(p.at(small + 0.5 * MIN_BAR_MS)).toBeLessThan(0.7);
	});

	it('follows a slow judge at its real pace', () => {
		const p = new BarPacer();
		p.update(run([{ to: 0.5, ms: 3000 }]), 0);
		expect(p.at(1500)).toBeCloseTo(0.25, 1);
	});

	it('creeps toward the end of the running test but stops short of it', () => {
		const p = new BarPacer();
		p.update({ phase: 'running', steps: [], next: 0.4 }, 0);
		const later = p.at(60_000);
		expect(later).toBeGreaterThan(0.3);
		expect(later).toBeLessThan(0.4);
	});

	it('fills the whole bar when the verdict comes with no progress at all', () => {
		const p = new BarPacer();
		p.finish(0);
		expect(p.at(MIN_BAR_MS / 2)).toBeCloseTo(0.5, 1);
		expect(p.settled(MIN_BAR_MS + 1)).toBe(true);
	});
});
