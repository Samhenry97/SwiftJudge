/**
 * A submission's state for its owner's result card: the verdict as they may see it, where it
 * first failed, and live progress while it runs. Owners see per-test detail for samples only
 * (PLAN.md section 8), so a hidden test is just "a hidden test".
 */
import { and, asc, eq, ne } from 'drizzle-orm';
import { asTeamSees } from '../../board.ts';
import type { JudgeProgress, SubmissionStatus } from '../../progress.ts';
import type { FailedAt } from '../../verdicts.ts';
import type { Db } from '../db/index.ts';
import { problemTests, submissions, testResults } from '../db/schema.ts';
import { roomStub } from './stubs.ts';

type Sub = typeof submissions.$inferSelect;

export async function submissionStatus(
	db: Db,
	env: Env,
	sub: Sub,
	room: string
): Promise<SubmissionStatus> {
	const seen = asTeamSees(sub);
	const shown = seen.state === 'done';
	const base = { id: sub.id, state: seen.state, verdict: seen.verdict };
	if (!shown) {
		let progress: JudgeProgress | null = null;
		if (seen.state === 'judging' && sub.state === 'judging') {
			// Progress is a nice extra. A room that can't answer just means a plain bar.
			progress = await roomStub(env, room)
				.progressOf(room, sub.id)
				.catch(() => null);
		}
		return { ...base, timeMs: null, memoryKb: null, failedAt: null, progress };
	}
	return {
		...base,
		timeMs: sub.timeMs,
		memoryKb: sub.memoryKb,
		failedAt: sub.verdict === 'AC' || sub.verdict === 'CE' ? null : await failedAt(db, sub),
		progress: null
	};
}

/** The first test that didn't pass, which decides the verdict. */
async function failedAt(db: Db, sub: Sub): Promise<FailedAt> {
	const [first] = await db
		.select({ ord: testResults.ord, isSample: problemTests.isSample })
		.from(testResults)
		.innerJoin(
			problemTests,
			and(
				eq(problemTests.problemId, sub.problemId),
				eq(problemTests.version, sub.version),
				eq(problemTests.ord, testResults.ord)
			)
		)
		.where(and(eq(testResults.submissionId, sub.id), ne(testResults.verdict, 'AC')))
		.orderBy(asc(testResults.ord))
		.limit(1);
	if (!first) return null;
	if (!first.isSample) return 'hidden';
	const samples = await db
		.select({ ord: problemTests.ord })
		.from(problemTests)
		.where(
			and(
				eq(problemTests.problemId, sub.problemId),
				eq(problemTests.version, sub.version),
				eq(problemTests.isSample, true)
			)
		)
		.orderBy(asc(problemTests.ord));
	return { sample: samples.findIndex((s) => s.ord === first.ord) + 1 };
}
