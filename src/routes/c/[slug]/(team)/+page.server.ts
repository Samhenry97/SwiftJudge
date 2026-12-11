import { fail, redirect } from '@sveltejs/kit';
import { env } from 'cloudflare:workers';
import { and, eq } from 'drizzle-orm';
import { asTeamSees } from '#lib/board.ts';
import { divisions, submissions } from '#lib/server/db/schema.ts';
import { field } from '#lib/server/forms.ts';
import { boardChanged } from '#lib/server/live-views.ts';
import { joinContest, teamContext } from '#lib/server/team.ts';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async (event) => {
	const { contest, access, team } = await teamContext(event, event.params.slug);
	const v = event.locals.viewer;
	// Site accounts with no role in an open contest can join it.
	const canJoin =
		v?.kind === 'account' &&
		contest.visibility === 'open' &&
		contest.state !== 'closed' &&
		!access.role &&
		!team;
	const divs = canJoin
		? await event.locals.db
				.select({ id: divisions.id, name: divisions.name })
				.from(divisions)
				.where(eq(divisions.contestId, contest.id))
				.orderBy(divisions.name)
		: [];
	// The team's own results. The feed updates them, but it carries only recent submissions, and
	// staff who also have a team get the staff feed, which has none.
	const mine = team
		? (
				await event.locals.db
					.select({
						id: submissions.id,
						problemId: submissions.problemId,
						state: submissions.state,
						verdict: submissions.verdict,
						published: submissions.published,
						createdAt: submissions.createdAt
					})
					.from(submissions)
					.where(and(eq(submissions.teamId, team.id), eq(submissions.contestId, contest.id)))
			).map(asTeamSees)
		: [];
	return { canJoin, divisions: divs, signedIn: !!v, mine };
};

export const actions: Actions = {
	join: async (event) => {
		const v = event.locals.viewer;
		if (v?.kind !== 'account') redirect(303, `/signin?next=/c/${event.params.slug}`);
		const { contest, access } = await teamContext(event, event.params.slug);
		if (access.role) return fail(400, { error: 'You already have a role in this contest.' });
		const form = await event.request.formData();
		let divisionId: string | null = field(form, 'division', 40) || null;
		const db = event.locals.db;
		const divs = await db
			.select({ id: divisions.id })
			.from(divisions)
			.where(eq(divisions.contestId, contest.id));
		if (divs.length && !divisionId) return fail(400, { error: 'Pick a division first.' });
		if (divisionId) {
			const [d] = await db
				.select({ id: divisions.id })
				.from(divisions)
				.where(and(eq(divisions.id, divisionId), eq(divisions.contestId, contest.id)))
				.limit(1);
			if (!d) divisionId = null;
		}
		const problem = await joinContest(db, v, contest, divisionId);
		if (problem) return fail(400, { error: problem });
		await boardChanged(env, contest.id);
		redirect(303, `/c/${contest.slug}`);
	}
};
