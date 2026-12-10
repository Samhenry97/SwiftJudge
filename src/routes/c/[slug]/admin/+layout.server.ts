import { loadContest } from '#lib/server/auth.ts';
import type { LayoutServerLoad } from './$types';

export const load: LayoutServerLoad = async (event) => {
	const { contest, access } = await loadContest(event, event.params.slug, 'manage');
	return {
		contest: {
			id: contest.id,
			slug: contest.slug,
			name: contest.name,
			visibility: contest.visibility,
			state: contest.state
		},
		siteAdmin: access.siteAdmin
	};
};
