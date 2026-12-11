import { describe, expect, it } from 'vitest';
import { newAliases } from './board.ts';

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
