import { loadContest } from '#lib/server/auth.ts';
import type { LayoutServerLoad } from './$types';

export const load: LayoutServerLoad = async (event) => {
	const { contest, access } = await loadContest(event, event.params.slug, [
		'judge',
		'contest_admin'
	]);
	return {
		contest: { id: contest.id, slug: contest.slug, name: contest.name },
		canManage: access.canManage
	};
};
