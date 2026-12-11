import { env } from 'cloudflare:workers';
import { loadContest } from '#lib/server/auth.ts';
import { problemName } from '#lib/letters.ts';
import { recentQueries } from '#lib/server/judging/testbox.ts';
import { contestProblems, problemVersions, teams } from '#lib/server/db/schema.ts';
import { and, asc, eq, inArray } from 'drizzle-orm';
import type { PageServerLoad } from './$types';

const PAGE = 50;

/** Every test box query in the contest, so judges can see how a team worked a problem out. */
export const load: PageServerLoad = async (event) => {
	const { contest } = await loadContest(event, event.params.slug, ['judge', 'contest_admin']);
	const db = event.locals.db;
	const q = event.url.searchParams;
	const problems = await db
		.select({
			id: contestProblems.problemId,
			letter: contestProblems.letter,
			title: problemVersions.title
		})
		.from(contestProblems)
		.innerJoin(
			problemVersions,
			and(
				eq(problemVersions.problemId, contestProblems.problemId),
				eq(problemVersions.version, contestProblems.version)
			)
		)
		.where(and(eq(contestProblems.contestId, contest.id), eq(problemVersions.kind, 'testbox')))
		.orderBy(asc(contestProblems.letter));
	const filter = {
		problemId: problems.find((p) => p.id === q.get('problem'))?.id,
		teamId: q.get('team')?.slice(0, 40) || undefined
	};
	const rows = await recentQueries(
		db,
		env.FILES,
		{
			contestId: contest.id,
			who: filter.teamId ? { contestId: contest.id, teamId: filter.teamId } : undefined,
			problemId: filter.problemId
		},
		PAGE
	);
	const teamIds = [...new Set(rows.map((r) => r.teamId).filter((t) => t !== null))];
	const names = teamIds.length
		? await db
				.select({ id: teams.id, name: teams.name })
				.from(teams)
				.where(and(eq(teams.contestId, contest.id), inArray(teams.id, teamIds)))
		: [];
	const teamName = new Map(names.map((t) => [t.id, t.name]));
	const problemNames = new Map(problems.map((p) => [p.id, problemName(p.letter, p.title)]));
	return {
		problems,
		filter,
		team: filter.teamId ? (teamName.get(filter.teamId) ?? null) : null,
		rows: rows.map((r) => ({
			...r,
			team: r.teamId ? (teamName.get(r.teamId) ?? '?') : '?',
			problem: problemNames.get(r.problemId) ?? '?'
		})),
		full: rows.length === PAGE
	};
};
