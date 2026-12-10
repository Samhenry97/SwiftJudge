import { describe, expect, it } from 'vitest';
import {
	checkUsernames,
	fillPattern,
	placeholders,
	slugify,
	usernameProblem
} from './usernames.ts';
import { parseCsvRecords } from './csv.ts';

describe('slugify', () => {
	it('lowercases, drops accents and dashes spaces', () => {
		expect(slugify('  École Polytechnique  ')).toBe('ecole-polytechnique');
		expect(slugify('São Paulo / Team #1')).toBe('sao-paulo-team-1');
		expect(slugify('a__b')).toBe('a-b');
	});
});

describe('usernameProblem', () => {
	it('accepts normal names', () => {
		expect(usernameProblem('team1')).toBeNull();
		expect(usernameProblem('bju.cs-3')).toBeNull();
	});
	it('rejects bad ones', () => {
		expect(usernameProblem('a')).not.toBeNull();
		expect(usernameProblem('-team')).not.toBeNull();
		expect(usernameProblem('Team')).not.toBeNull();
		expect(usernameProblem('x'.repeat(33))).not.toBeNull();
	});
});

describe('fillPattern', () => {
	it('counts with {n}', () => {
		expect(fillPattern('team{n}', [{}, {}, {}])).toEqual(['team1', 'team2', 'team3']);
		expect(fillPattern('team{n}', [{}, {}], 10)).toEqual(['team10', 'team11']);
	});
	it('reads columns by name in any case', () => {
		const rows = [{ School: 'Bob Jones', Name: 'Ünder Dogs' }];
		expect(fillPattern('{school}-{N}', rows)).toEqual(['bob-jones-1']);
		expect(fillPattern('{name}', rows)).toEqual(['under-dogs']);
	});
	it('lists placeholders', () => {
		expect(placeholders('{School}-{n}')).toEqual(['school', 'n']);
	});
});

describe('checkUsernames', () => {
	it('flags clashes with the contest and within the list', () => {
		const out = checkUsernames(['team1', 'team2', 'team2', 'Bad'], ['team1']);
		expect(out.map((c) => c.problem === null)).toEqual([false, false, false, false]);
		expect(out[0].problem).toMatch(/taken/);
		expect(out[1].problem).toMatch(/more than once/);
	});
});

describe('parseCsvRecords', () => {
	it('handles quotes, CRLF and a BOM', () => {
		const csv = '﻿name,school\r\n"Smith, Jones",BJU\r\n"Say ""hi""",MIT\r\n\r\n';
		expect(parseCsvRecords(csv)).toEqual({
			columns: ['name', 'school'],
			rows: [
				{ name: 'Smith, Jones', school: 'BJU' },
				{ name: 'Say "hi"', school: 'MIT' }
			]
		});
	});
});
