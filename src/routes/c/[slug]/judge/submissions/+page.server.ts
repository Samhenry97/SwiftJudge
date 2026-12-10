import { loadContest } from '#lib/server/auth.ts';
import { listSubmissions, PAGE } from '#lib/server/judging/pages.ts';
import { contestProblems } from '#lib/server/db/schema.ts';
import { asc, eq } from 'drizzle-orm';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async (event) => {
	const { contest } = await loadContest(event, event.params.slug, ['judge', 'contest_admin']);
	const q = event.url.searchParams;
	const filter = {
		problemId: q.get('problem')?.slice(0, 40) || undefined,
		verdict: q.get('verdict')?.slice(0, 10) || undefined,
		before: q.get('before')?.slice(0, 40) || undefined
	};
	const [rows, problems] = await Promise.all([
		listSubmissions(event.locals.db, contest.id, filter),
		event.locals.db
			.select({ id: contestProblems.problemId, letter: contestProblems.letter })
			.from(contestProblems)
			.where(eq(contestProblems.contestId, contest.id))
			.orderBy(asc(contestProblems.letter))
	]);
	return { rows: rows.slice(0, PAGE), more: rows.length > PAGE, problems, filter };
};
