import { error } from '@sveltejs/kit';
import { env } from 'cloudflare:workers';
import { loadContest } from '#lib/server/auth.ts';
import { liveStart, viewFor } from '#lib/server/live-views.ts';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async (event) => {
	const { contest, access } = await loadContest(event, event.params.slug);
	const view = await viewFor(event.locals.db, event.locals.viewer, contest, access);
	if (!view) error(403, "You don't have access to this board.");
	const live = await liveStart(env, contest.id, view);
	return {
		contest: { slug: contest.slug, name: contest.name },
		audienceToken: view.kind === 'staff' ? contest.audienceToken : null,
		...live
	};
};
