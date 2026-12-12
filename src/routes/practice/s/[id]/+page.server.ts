import { error } from '@sveltejs/kit';
import { and, asc, eq, isNull } from 'drizzle-orm';
import { requireAccount } from '#lib/server/auth.ts';
import { getBlobPreview } from '#lib/server/blobs.ts';
import {
	languages,
	problemTests,
	problemVersions,
	problems,
	submissions,
	testResults
} from '#lib/server/db/schema.ts';
import type { PageServerLoad } from './$types';

/**
 * One practice submission, for the account that sent it (and site admins). Like teams, you see
 * results for samples only, never hidden tests' data (PLAN.md section 8).
 */
export const load: PageServerLoad = async (event) => {
	const viewer = requireAccount(event);
	const db = event.locals.db;
	const [row] = await db
		.select({
			sub: submissions,
			slug: problems.slug,
			title: problemVersions.title,
			kind: problemVersions.kind,
			language: languages.name,
			editorMode: languages.editorMode
		})
		.from(submissions)
		.innerJoin(problems, eq(problems.id, submissions.problemId))
		.innerJoin(
			problemVersions,
			and(
				eq(problemVersions.problemId, submissions.problemId),
				eq(problemVersions.version, submissions.version)
			)
		)
		.innerJoin(languages, eq(languages.id, submissions.languageId))
		.where(and(eq(submissions.id, event.params.id), isNull(submissions.contestId)));
	if (!row || (row.sub.accountId !== viewer.account.id && !viewer.account.isAdmin)) {
		error(404, 'No submission here.');
	}
	const s = row.sub;
	const [samples, source] = await Promise.all([
		db
			.select({
				ord: testResults.ord,
				verdict: testResults.verdict,
				timeMs: testResults.timeMs,
				memoryKb: testResults.memoryKb,
				skipped: testResults.skipped
			})
			.from(testResults)
			.innerJoin(
				problemTests,
				and(
					eq(problemTests.problemId, s.problemId),
					eq(problemTests.version, s.version),
					eq(problemTests.ord, testResults.ord)
				)
			)
			.where(and(eq(testResults.submissionId, s.id), eq(problemTests.isSample, true)))
			.orderBy(asc(testResults.ord)),
		getBlobPreview(s.sourceHash)
	]);
	return {
		sub: {
			id: s.id,
			state: s.state,
			verdict: s.verdict,
			timeMs: s.timeMs,
			memoryKb: s.memoryKb,
			createdAt: s.createdAt,
			compileOutput: s.verdict === 'CE' ? s.compileOutput : null
		},
		problem: { slug: row.slug, title: row.title, kind: row.kind },
		language: row.language,
		samples,
		source: source ?? { text: '', size: 0, cut: false }
	};
};
