import { and, desc, eq, isNull, lt } from 'drizzle-orm';
import { requireAccount } from '#lib/server/auth.ts';
import { languages, problemVersions, problems, submissions } from '#lib/server/db/schema.ts';
import type { PageServerLoad } from './$types';

const PAGE = 50;

/** Your practice submissions, newest first. `?problem=slug` keeps one problem's. */
export const load: PageServerLoad = async (event) => {
	const viewer = requireAccount(event);
	const before = event.url.searchParams.get('before');
	const problem = event.url.searchParams.get('problem');
	const rows = await event.locals.db
		.select({
			id: submissions.id,
			createdAt: submissions.createdAt,
			state: submissions.state,
			verdict: submissions.verdict,
			timeMs: submissions.timeMs,
			slug: problems.slug,
			title: problemVersions.title,
			language: languages.name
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
		.where(
			and(
				eq(submissions.accountId, viewer.account.id),
				isNull(submissions.contestId),
				before ? lt(submissions.id, before) : undefined,
				problem ? eq(problems.slug, problem) : undefined
			)
		)
		.orderBy(desc(submissions.id))
		.limit(PAGE + 1);
	return {
		rows: rows.slice(0, PAGE),
		more: rows.length > PAGE ? rows[PAGE - 1].id : null,
		problem: problem && rows.length ? { slug: problem, title: rows[0].title } : null
	};
};
