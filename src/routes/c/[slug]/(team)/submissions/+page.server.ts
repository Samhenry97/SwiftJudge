import { and, desc, eq } from 'drizzle-orm';
import { contestProblems, languages, submissions } from '#lib/server/db/schema.ts';
import { requireTeam } from '#lib/server/team.ts';
import { asTeamSees } from '#lib/board.ts';
import type { PageServerLoad } from './$types';

/** The team's own submissions, newest first. Held ones look like they're still judging. */
export const load: PageServerLoad = async (event) => {
	const { contest, team } = await requireTeam(event, event.params.slug);
	const rows = await event.locals.db
		.select({
			id: submissions.id,
			problemId: submissions.problemId,
			letter: contestProblems.letter,
			language: languages.name,
			state: submissions.state,
			verdict: submissions.verdict,
			published: submissions.published,
			afterContest: submissions.afterContest,
			contestTimeMs: submissions.contestTimeMs,
			createdAt: submissions.createdAt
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
		.where(and(eq(submissions.contestId, contest.id), eq(submissions.teamId, team.id)))
		.orderBy(desc(submissions.id))
		.limit(500);
	return {
		submissions: rows.map(asTeamSees)
	};
};
