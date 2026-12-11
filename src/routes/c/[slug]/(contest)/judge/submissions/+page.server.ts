import { loadContest } from '#lib/server/auth.ts';
import { listSubmissions, PAGE } from '#lib/server/judging/pages.ts';
import { contestProblemList } from '#lib/server/problems.ts';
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
		contestProblemList(event.locals.db, contest.id)
	]);
	return {
		rows: rows.slice(0, PAGE),
		more: rows.length > PAGE,
		problems: problems.map((p) => ({ id: p.problemId, letter: p.letter, title: p.title })),
		filter
	};
};
