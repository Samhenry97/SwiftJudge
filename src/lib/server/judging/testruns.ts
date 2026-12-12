/**
 * Staff test runs: a solution judged against a problem version without recording a submission.
 * Nothing goes in D1, so a test run never locks a version, enters the audit log or touches a
 * board. The practice room keeps each run in its own storage, with failing output in R2 under
 * `testruns/<id>/`, and deletes both after TEST_RUN_TTL_MS. The source is a blob, like a kept
 * solution's, so the room only holds its hash. No I/O here, so the rules are easy to test.
 */
import { PRIORITY, testJobKey, type Job } from './queue.ts';
import type { Stored } from './results.ts';

/** How long a test run and its output are kept. */
export const TEST_RUN_TTL_MS = 60 * 60_000;
/** Most test runs waiting or running for one problem at once. */
export const MAX_OPEN_TEST_RUNS = 30;
/** Per-test stderr kept for a test run, so a run with many tests stays small in storage. */
const STDERR_BYTES = 2048;

export type TestRunSpec = {
	problemId: string;
	version: number;
	languageId: string;
	/** The source, in R2 under its hash (blobs.ts). */
	sourceHash: string;
	sourceSize: number;
	/** What the page shows, like a solution's name or "Pasted code". */
	label: string;
	/** Set when the run is one of the problem's kept solutions. */
	solutionId: string | null;
	/** The verdict a kept solution should get. */
	expected: string | null;
};

export type TestRun = TestRunSpec & {
	id: string;
	/** Account or contest login that started it. */
	by: string;
	createdAt: number;
	state: 'queued' | 'judging' | 'done';
	attempts: number;
	finishedAt: number | null;
	result: Stored | null;
};

/** What the page lists: everything but the result. */
export type TestRunSummary = Omit<TestRun, 'result'> & {
	verdict: string | null;
	timeMs: number | null;
};

export const testRunKey = (id: string) => `test:${id}`;

export const testRunJob = (run: TestRun): Job => ({
	key: testJobKey(run.id),
	lane: 'box',
	priority: PRIORITY.test,
	at: run.createdAt,
	submissionId: '',
	rejudgeId: null,
	testRunId: run.id,
	attempts: run.attempts
});

export const summarize = (run: TestRun): TestRunSummary => {
	const { result, ...rest } = run;
	return { ...rest, verdict: result?.verdict ?? null, timeMs: result?.timeMs ?? null };
};

export const isExpired = (run: TestRun, now: number) => run.createdAt + TEST_RUN_TTL_MS <= now;

/** Trims per-test stderr so a finished run fits comfortably in Durable Object storage. */
export function trimForStorage(s: Stored): Stored {
	return {
		...s,
		tests: s.tests.map((t) => ({
			...t,
			stderr: t.stderr ? t.stderr.slice(0, STDERR_BYTES) : (t.stderr ?? null)
		}))
	};
}

/** The slowest test's CPU time, ignoring skipped tests, or null when nothing ran. */
export function slowestTest(s: Stored): number | null {
	const times = s.tests.filter((t) => !t.skipped).map((t) => t.timeMs ?? 0);
	return times.length ? Math.max(...times) : null;
}

/**
 * A time limit suggestion for an accepted run: at least 1.5 times the slowest test (PLAN.md
 * section 4.1), rounded up to the next 100 ms. Null when the current limit already covers it.
 */
export function suggestedLimitMs(slowestMs: number, limitMs: number): number | null {
	const want = Math.ceil((slowestMs * 1.5) / 100) * 100;
	return want > limitMs ? want : null;
}
