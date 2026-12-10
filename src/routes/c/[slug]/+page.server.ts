import { error, redirect } from '@sveltejs/kit';
import { eq } from 'drizzle-orm';
import { contests } from '#lib/server/db/schema.ts';
import { loadContest } from '#lib/server/auth.ts';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async (event) => {
	const { locals, params } = event;
	if (!locals.viewer) {
		const [c] = await locals.db
			.select({ visibility: contests.visibility })
			.from(contests)
			.where(eq(contests.slug, params.slug))
			.limit(1);
		if (!c) error(404, 'No contest here.');
		if (c.visibility === 'private') redirect(303, `/c/${params.slug}/login`);
	}
	const { contest, access } = await loadContest(event, params.slug);
	return {
		contest: {
			slug: contest.slug,
			name: contest.name,
			visibility: contest.visibility,
			state: contest.state
		},
		role: access.role,
		canManage: access.canManage
	};
};
