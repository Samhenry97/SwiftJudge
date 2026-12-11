import { describe, expect, it } from 'vitest';
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { buildPackage, parsePackage } from './packages.ts';

const lang = (ext: string) => ({ cpp: 'cpp', cc: 'cpp', py: 'python3' })[ext] ?? null;

function kattisZip() {
	return zipSync({
		'hello/problem.yaml': strToU8(
			'name: Hello\nvalidation: custom\nvalidator_flags: float_tolerance 1e-6\nlimits:\n  memory: 512\n'
		),
		'hello/.timelimit': strToU8('1.5\n'),
		'hello/problem_statement/problem.en.tex': strToU8(
			'\\problemname{Hello}\n\\section*{Input}\nOne line.\n\\illustration{0.3}{fig}{x}'
		),
		'hello/problem_statement/fig.png': new Uint8Array([0x89, 0x50, 0x4e, 0x47]),
		'hello/data/sample/1.in': strToU8('1\n'),
		'hello/data/sample/1.ans': strToU8('2\n'),
		'hello/data/secret/10.in': strToU8('10\n'),
		'hello/data/secret/10.ans': strToU8('11\n'),
		'hello/data/secret/2.in': strToU8('2\n'),
		'hello/data/secret/2.ans': strToU8('3\n'),
		'hello/data/secret/3.in': strToU8('3\n'),
		'hello/output_validators/v/validate.cc': strToU8('int main(){}'),
		'hello/output_validators/v/validate.h': strToU8('// helper'),
		'hello/submissions/accepted/a.py': strToU8('print(1)')
	});
}

describe('parsePackage', () => {
	it('reads a legacy Kattis package', () => {
		const p = parsePackage(kattisZip(), lang);
		expect(p.title).toBe('Hello');
		expect(p.kind).toBe('standard');
		expect(p.settings).toEqual({
			timeLimitMs: 1500,
			memoryLimitMb: 512,
			comparison: { floatAbs: 1e-6, floatRel: 1e-6 }
		});
		expect(p.tests.map((t) => [t.name, t.isSample])).toEqual([
			['sample/1', true],
			['secret/2', false],
			['secret/10', false]
		]);
		expect(p.warnings.some((w) => w.includes('secret/3.in'))).toBe(true);
		expect(p.statementMd).toContain('## Input');
		expect(p.statementMd).toContain('![](fig.png)');
		expect(p.files.map((f) => f.name)).toEqual(['fig.png']);
		expect(p.program?.role).toBe('checker');
		expect(p.program?.main.name).toBe('validate.cc');
		expect(p.program?.extras.map((f) => f.name)).toEqual(['validate.h']);
	});

	it('keeps single-file solutions from submissions/', () => {
		const zip = zipSync({
			'problem.yaml': strToU8('name: S\n'),
			'data/sample/1.in': strToU8('1\n'),
			'data/sample/1.ans': strToU8('1\n'),
			'submissions/accepted/good.py': strToU8('print(1)'),
			'submissions/wrong_answer/bad.cpp': strToU8('int main(){}'),
			'submissions/time_limit_exceeded/slow.java': strToU8('class Main {}'),
			'submissions/accepted/multi/a.py': strToU8('x'),
			'submissions/mixed/m.py': strToU8('x')
		});
		const p = parsePackage(zip, lang);
		expect(p.solutions.map((s) => [s.name, s.languageId, s.expected])).toEqual([
			['good.py', 'python3', 'AC'],
			['bad.cpp', 'cpp', 'WA']
		]);
		expect(p.warnings.some((w) => w.includes('Skipped 3 files in submissions/'))).toBe(true);
	});

	it('reads interactive samples with their interaction', async () => {
		const zip = zipSync({
			'problem.yaml': strToU8('name: Guess\nvalidation: custom interactive\n'),
			'data/sample/1.in': strToU8('7\n'),
			'data/sample/1.ans': strToU8('7\n'),
			'data/sample/1.interaction': strToU8('>5\n<higher\n>7\n<correct\n'),
			'output_validators/i/interactor.py': strToU8('import sys')
		});
		const p = parsePackage(zip, lang);
		expect(p.kind).toBe('interactive');
		expect(p.program?.role).toBe('interactor');
		expect(strFromU8(p.tests[0].interaction!)).toContain('<correct');

		const blobs: Record<string, Uint8Array> = { a: strToU8('7\n'), x: strToU8('>5\n') };
		const out = await buildPackage(
			{
				title: 'Guess',
				statementMd: '',
				kind: 'interactive',
				settings: {
					timeLimitMs: 1000,
					memoryLimitMb: 256,
					outputLimitKb: 8192,
					comparison: { lenientWhitespace: true, floatAbs: null, floatRel: null }
				},
				programs: {},
				tests: [
					{
						name: 'sample/1',
						isSample: true,
						inputHash: 'a',
						answerHash: 'a',
						interactionHash: 'x'
					}
				],
				files: []
			},
			async (h) => blobs[h]
		);
		expect(strFromU8(unzipSync(out)['data/sample/1.interaction'])).toBe('>5\n');
	});

	it('rejects junk', () => {
		expect(() => parsePackage(strToU8('not a zip'), lang)).toThrow(/zip/);
	});
});

describe('buildPackage', () => {
	it('round-trips through parsePackage', async () => {
		const blobs: Record<string, Uint8Array> = {
			a: strToU8('1\n'),
			b: strToU8('2\n'),
			c: strToU8('x')
		};
		const zip = await buildPackage(
			{
				title: 'Round',
				statementMd: 'Hi ![](c.png)',
				kind: 'standard',
				settings: {
					timeLimitMs: 2000,
					memoryLimitMb: 256,
					outputLimitKb: 8192,
					comparison: { lenientWhitespace: true, floatAbs: null, floatRel: 0.001 }
				},
				programs: {},
				tests: [{ name: 'sample/1', isSample: true, inputHash: 'a', answerHash: 'b' }],
				files: [{ name: 'c.png', kind: 'image', hash: 'c' }],
				solutions: [{ name: 'sol.py', expected: 'TLE', sourceHash: 'c' }]
			},
			async (h) => blobs[h]
		);
		expect(strFromU8(unzipSync(zip)['data/sample/1.ans'])).toBe('2\n');
		const p = parsePackage(zip, lang);
		expect(p.title).toBe('Round');
		expect(p.settings.timeLimitMs).toBe(2000);
		expect(p.settings.comparison).toEqual({ floatRel: 0.001 });
		expect(p.tests).toHaveLength(1);
		expect(p.files[0].name).toBe('c.png');
		expect(p.solutions.map((s) => [s.name, s.expected])).toEqual([['sol.py', 'TLE']]);
	});
});
