import { error } from '@sveltejs/kit';
import { and, asc, eq } from 'drizzle-orm';
import { getBlobPreview } from '#lib/server/blobs.ts';
import {
	contestProblems,
	languages,
	problemTests,
	problemVersions,
	submissions,
	testResults
} from '#lib/server/db/schema.ts';
import { requireTeam } from '#lib/server/team.ts';
import { asTeamSees } from '#lib/board.ts';
import type { PageServerLoad } from './$types';

/**
 * One of the team's own submissions (PLAN.md section 8): results for samples only, compiler
 * output on a Compile Error, and the judge's note. Nothing shows until the verdict is published.
 */
export const load: PageServerLoad = async (event) => {
	const { contest, team } = await requireTeam(event, event.params.slug);
	const db = event.locals.db;
	const [row] = await db
		.select({
			sub: submissions,
			letter: contestProblems.letter,
			title: problemVersions.title,
			language: languages.name
		})
		.from(submissions)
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
		.where(
			and(
				eq(submissions.id, event.params.id),
				eq(submissions.contestId, contest.id),
				eq(submissions.teamId, team.id)
			)
		)
		.limit(1);
	if (!row) error(404, 'No submission here.');
	const s = row.sub;
	const shown = s.state === 'done' && s.published;
	const seen = asTeamSees(s);
	const [samples, source] = await Promise.all([
		shown
			? db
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
					.orderBy(asc(testResults.ord))
			: Promise.resolve([]),
		getBlobPreview(s.sourceHash)
	]);
	return {
		sub: {
			id: s.id,
			state: seen.state,
			verdict: seen.verdict,
			timeMs: shown ? s.timeMs : null,
			memoryKb: shown ? s.memoryKb : null,
			createdAt: s.createdAt,
			contestTimeMs: s.contestTimeMs,
			afterContest: s.afterContest,
			compileOutput: shown && s.verdict === 'CE' ? s.compileOutput : null,
			note: shown ? s.note : null
		},
		problem: { letter: row.letter, title: row.title },
		language: row.language,
		samples,
		source: source ?? { text: '', size: 0, cut: false }
	};
};
