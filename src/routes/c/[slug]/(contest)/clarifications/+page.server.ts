import { fail } from '@sveltejs/kit';
import { env } from 'cloudflare:workers';
import { field } from '#lib/server/forms.ts';
import { boardChanged } from '#lib/server/live-views.ts';
import {
	askClarification,
	MAX_CLARIFICATION,
	requireTeam,
	visibleProblems
} from '#lib/server/team.ts';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async (event) => {
	await requireTeam(event, event.params.slug);
	return { max: MAX_CLARIFICATION };
};

export const actions: Actions = {
	ask: async (event) => {
		const ctx = await requireTeam(event, event.params.slug);
		const form = await event.request.formData();
		const question = field(form, 'question', MAX_CLARIFICATION + 100);
		const problem = field(form, 'problem', 40);
		let problemId: string | null = null;
		if (problem) {
			// Only problems this team can see, so a question can't name one it shouldn't know.
			const seen = await visibleProblems(event.locals.db, ctx);
			if (!seen.some((p) => p.id === problem)) {
				return fail(400, { error: 'Pick a problem from the list.', question });
			}
			problemId = problem;
		}
		const res = await askClarification(event.locals.db, ctx, { problemId, question });
		if (!res.ok) return fail(400, { error: res.error, question });
		await boardChanged(env, ctx.contest.id);
		return { asked: true };
	}
};
