import { describe, expect, it } from 'vitest';
import { JobQueue, PRIORITY, jobKey, type Job } from './queue.ts';
import {
	isExpired,
	slowestTest,
	suggestedLimitMs,
	summarize,
	TEST_RUN_TTL_MS,
	testRunJob,
	trimForStorage,
	type TestRun
} from './testruns.ts';
import type { Stored } from './results.ts';

const run = (over: Partial<TestRun> = {}): TestRun => ({
	id: 'T1',
	problemId: 'P',
	version: 2,
	languageId: 'python3',
	sourceHash: 'a'.repeat(64),
	sourceSize: 8,
	label: 'Pasted code',
	solutionId: null,
	expected: null,
	by: 'A',
	createdAt: 1000,
	state: 'queued',
	attempts: 0,
	finishedAt: null,
	result: null,
	...over
});

const stored = (tests: Partial<Stored['tests'][number]>[]): Stored => ({
	verdict: 'AC',
	forceHold: false,
	timeMs: 0,
	memoryKb: 0,
	compileOutput: null,
	judgeMessage: null,
	tests: tests.map((t, i) => ({ ord: i + 1, verdict: 'AC', timeMs: 0, memoryKb: 0, ...t }))
});

describe('test runs', () => {
	it('queue behind submissions and rejudges in the box lane', () => {
		const q = new JobQueue();
		const sub = (id: string, priority: number, lane: Job['lane'] = 'box'): Job => ({
			key: jobKey(id),
			lane,
			priority,
			at: 5000,
			submissionId: id,
			rejudgeId: null,
			attempts: 0
		});
		q.add(testRunJob(run()));
		q.add(sub('s', PRIORITY.submission));
		expect(q.take('box', 'x', 0, 1000, 't1')?.submissionId).toBe('s');
		const t = q.take('box', 'y', 0, 1000, 't2');
		expect(t?.testRunId).toBe('T1');
		expect(t?.key).toBe('t:T1');
	});

	it('expire after the time to live', () => {
		expect(isExpired(run(), 1000 + TEST_RUN_TTL_MS - 1)).toBe(false);
		expect(isExpired(run(), 1000 + TEST_RUN_TTL_MS)).toBe(true);
	});

	it('list without their result', () => {
		const s = summarize(run({ state: 'done', result: stored([{ timeMs: 5 }]) }));
		expect('result' in s).toBe(false);
		expect(s.verdict).toBe('AC');
	});

	it('keep stderr short in storage', () => {
		const t = trimForStorage(stored([{ stderr: 'x'.repeat(10_000) }]));
		expect(t.tests[0].stderr).toHaveLength(2048);
	});

	it('find the slowest test, ignoring skipped ones', () => {
		expect(
			slowestTest(stored([{ timeMs: 40 }, { timeMs: 900, skipped: true }, { timeMs: 70 }]))
		).toBe(70);
		expect(slowestTest(stored([]))).toBeNull();
	});

	it('suggest a limit of 1.5 times the slowest test, only when it is above the limit', () => {
		expect(suggestedLimitMs(1500, 2000)).toBe(2300);
		expect(suggestedLimitMs(1000, 2000)).toBeNull();
		expect(suggestedLimitMs(1333, 1000)).toBe(2000);
	});
});
