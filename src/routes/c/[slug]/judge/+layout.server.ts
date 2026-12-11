import { loadContest } from '#lib/server/auth.ts';
import { contestProblems, problemVersions } from '#lib/server/db/schema.ts';
import { and, eq } from 'drizzle-orm';
import type { LayoutServerLoad } from './$types';

export const load: LayoutServerLoad = async (event) => {
	const { contest, access } = await loadContest(event, event.params.slug, [
		'judge',
		'contest_admin'
	]);
	const [testbox] = await event.locals.db
		.select({ id: contestProblems.problemId })
		.from(contestProblems)
		.innerJoin(
			problemVersions,
			and(
				eq(problemVersions.problemId, contestProblems.problemId),
				eq(problemVersions.version, contestProblems.version)
			)
		)
		.where(and(eq(contestProblems.contestId, contest.id), eq(problemVersions.kind, 'testbox')))
		.limit(1);
	return {
		contest: { id: contest.id, slug: contest.slug, name: contest.name },
		canManage: access.canManage,
		hasTestbox: Boolean(testbox)
	};
};
