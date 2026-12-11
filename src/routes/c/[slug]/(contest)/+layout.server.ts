import { redirect } from '@sveltejs/kit';
import { env } from 'cloudflare:workers';
import { and, eq } from 'drizzle-orm';
import { contests, divisions, submissions } from '#lib/server/db/schema.ts';
import { teamContext, visibleProblems } from '#lib/server/team.ts';
import { feedStart, viewFor } from '#lib/server/live-views.ts';
import type { LayoutServerLoad } from './$types';

/** Every team page: the contest, the viewer's team, the problems they see and the live feed. */
export const load: LayoutServerLoad = async (event) => {
	const { locals, params } = event;
	if (!locals.viewer) {
		const [c] = await locals.db
			.select({ visibility: contests.visibility })
			.from(contests)
			.where(eq(contests.slug, params.slug))
			.limit(1);
		if (c?.visibility === 'private') redirect(303, `/c/${params.slug}/login`);
	}
	const ctx = await teamContext(event, params.slug);
	const db = locals.db;
	const [problems, view, solved] = await Promise.all([
		visibleProblems(db, ctx),
		viewFor(db, locals.viewer, ctx.contest, ctx.access),
		// Problems the team has a published Accepted on, for the ticks on the letters.
		ctx.team
			? db
					.selectDistinct({ id: submissions.problemId })
					.from(submissions)
					.where(
						and(
							eq(submissions.teamId, ctx.team.id),
							eq(submissions.contestId, ctx.contest.id),
							eq(submissions.state, 'done'),
							eq(submissions.verdict, 'AC'),
							eq(submissions.published, true)
						)
					)
			: []
	]);
	const feed = view ? await feedStart(env, ctx.contest.id, view) : null;
	const c = ctx.contest;
	const v = locals.viewer;
	// Site accounts with no role in an open contest can join it, from any of its pages.
	const canJoin =
		v?.kind === 'account' &&
		c.visibility === 'open' &&
		c.state !== 'closed' &&
		!ctx.access.role &&
		!ctx.team;
	const join = canJoin
		? {
				divisions: await db
					.select({ id: divisions.id, name: divisions.name })
					.from(divisions)
					.where(eq(divisions.contestId, c.id))
					.orderBy(divisions.name)
			}
		: null;
	return {
		contest: { id: c.id, slug: c.slug, name: c.name, visibility: c.visibility, state: c.state },
		role: ctx.access.role,
		canManage: ctx.access.canManage,
		staff: ctx.staff,
		team: ctx.team ? { name: ctx.team.name, alias: ctx.team.alias } : null,
		open: ctx.open,
		problems,
		solved: solved.map((s) => s.id),
		feed,
		join,
		signedIn: !!v
	};
};
