/** Reads for the judge pages (PLAN.md section 4.6). Judges see real team names. */
import { and, asc, desc, eq, lt, type SQL } from 'drizzle-orm';
import type { Db } from '../db/index.ts';
import {
	accounts,
	contestLogins,
	contestProblems,
	languages,
	problemTests,
	problemVersions,
	submissions,
	teams,
	testResults,
	verdictChanges
} from '../db/schema.ts';

const row = {
	id: submissions.id,
	createdAt: submissions.createdAt,
	contestTimeMs: submissions.contestTimeMs,
	afterContest: submissions.afterContest,
	state: submissions.state,
	verdict: submissions.verdict,
	published: submissions.published,
	timeMs: submissions.timeMs,
	memoryKb: submissions.memoryKb,
	claimedBy: submissions.claimedBy,
	claimedByName: submissions.claimedByName,
	claimExpiresAt: submissions.claimExpiresAt,
	problemId: submissions.problemId,
	version: submissions.version,
	letter: contestProblems.letter,
	title: problemVersions.title,
	team: teams.name,
	language: languages.name
};

function listQuery(db: Db, where: SQL | undefined) {
	return db
		.select(row)
		.from(submissions)
		.innerJoin(teams, eq(teams.id, submissions.teamId))
		.innerJoin(languages, eq(languages.id, submissions.languageId))
		.leftJoin(
			contestProblems,
			and(
				eq(contestProblems.contestId, submissions.contestId),
				eq(contestProblems.problemId, submissions.problemId)
			)
		)
		.leftJoin(
			problemVersions,
			and(
				eq(problemVersions.problemId, submissions.problemId),
				eq(problemVersions.version, submissions.version)
			)
		)
		.where(where);
}

export type SubmissionRow = Awaited<ReturnType<typeof listQuery>>[number];

/** Held submissions waiting for a judge, oldest first. */
export const heldQueue = (db: Db, contestId: string) =>
	listQuery(
		db,
		and(
			eq(submissions.contestId, contestId),
			eq(submissions.state, 'done'),
			eq(submissions.published, false)
		)
	).orderBy(asc(submissions.createdAt));

export const PAGE = 100;

/** Every submission, newest first, filtered by problem or verdict. */
export function listSubmissions(
	db: Db,
	contestId: string,
	f: { problemId?: string; verdict?: string; before?: string }
) {
	const where: SQL[] = [eq(submissions.contestId, contestId)];
	if (f.problemId) where.push(eq(submissions.problemId, f.problemId));
	if (f.verdict === 'pending') where.push(eq(submissions.published, false));
	else if (f.verdict) where.push(eq(submissions.verdict, f.verdict));
	if (f.before) where.push(lt(submissions.id, f.before));
	return listQuery(db, and(...where))
		.orderBy(desc(submissions.id))
		.limit(PAGE + 1);
}

/** One submission with its tests and history, or null if it isn't in this contest. */
export async function submissionDetail(db: Db, contestId: string, id: string) {
	const [sub] = await db
		.select({
			sub: submissions,
			letter: contestProblems.letter,
			team: teams.name,
			language: languages.name,
			sourceName: languages.sourceName,
			title: problemVersions.title,
			kind: problemVersions.kind
		})
		.from(submissions)
		.innerJoin(teams, eq(teams.id, submissions.teamId))
		.innerJoin(languages, eq(languages.id, submissions.languageId))
		.leftJoin(
			contestProblems,
			and(
				eq(contestProblems.contestId, submissions.contestId),
				eq(contestProblems.problemId, submissions.problemId)
			)
		)
		.leftJoin(
			problemVersions,
			and(
				eq(problemVersions.problemId, submissions.problemId),
				eq(problemVersions.version, submissions.version)
			)
		)
		.where(and(eq(submissions.id, id), eq(submissions.contestId, contestId)));
	if (!sub) return null;
	const [tests, history] = await Promise.all([
		db
			.select({
				ord: testResults.ord,
				verdict: testResults.verdict,
				timeMs: testResults.timeMs,
				wallMs: testResults.wallMs,
				memoryKb: testResults.memoryKb,
				exitCode: testResults.exitCode,
				signal: testResults.signal,
				slowerTimeMs: testResults.slowerTimeMs,
				skipped: testResults.skipped,
				message: testResults.message,
				stderr: testResults.stderr,
				hasOutput: testResults.outputKey,
				outputBytes: testResults.outputBytes,
				outputTruncated: testResults.outputTruncated,
				name: problemTests.name,
				isSample: problemTests.isSample
			})
			.from(testResults)
			.leftJoin(
				problemTests,
				and(
					eq(problemTests.problemId, sub.sub.problemId),
					eq(problemTests.version, sub.sub.version),
					eq(problemTests.ord, testResults.ord)
				)
			)
			.where(eq(testResults.submissionId, id))
			.orderBy(asc(testResults.ord)),
		db
			.select({
				at: verdictChanges.at,
				from: verdictChanges.fromVerdict,
				to: verdictChanges.toVerdict,
				toPublished: verdictChanges.toPublished,
				reason: verdictChanges.reason,
				note: verdictChanges.note,
				rejudgeId: verdictChanges.rejudgeId,
				account: accounts.username,
				login: contestLogins.username
			})
			.from(verdictChanges)
			.leftJoin(accounts, eq(accounts.id, verdictChanges.byAccountId))
			.leftJoin(contestLogins, eq(contestLogins.id, verdictChanges.byLoginId))
			.where(eq(verdictChanges.submissionId, id))
			.orderBy(asc(verdictChanges.at))
	]);
	return {
		...sub,
		tests: tests.map((t) => ({ ...t, hasOutput: t.hasOutput !== null })),
		history: history.map((h) => ({ ...h, by: h.account ?? h.login ?? null }))
	};
}

/** The R2 keys behind one test of a submission, for the diff view and downloads. */
export async function testFiles(db: Db, contestId: string, submissionId: string, ord: number) {
	const [r] = await db
		.select({
			outputKey: testResults.outputKey,
			inputHash: problemTests.inputHash,
			answerHash: problemTests.answerHash
		})
		.from(submissions)
		.leftJoin(
			testResults,
			and(eq(testResults.submissionId, submissions.id), eq(testResults.ord, ord))
		)
		.leftJoin(
			problemTests,
			and(
				eq(problemTests.problemId, submissions.problemId),
				eq(problemTests.version, submissions.version),
				eq(problemTests.ord, ord)
			)
		)
		.where(and(eq(submissions.id, submissionId), eq(submissions.contestId, contestId)));
	return r ?? null;
}
