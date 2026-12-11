import { ACTIONS, listActivity } from '#lib/server/activity.ts';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ parent, locals, url }) => {
	const { contest } = await parent();
	const q = url.searchParams;
	const filter = { action: q.get('action') ?? '', actor: q.get('actor') ?? '' };
	const log = await listActivity(locals.db, {
		...filter,
		contestId: contest.id,
		before: q.get('before') ?? undefined
	});
	return { ...log, filter, actions: ACTIONS };
};
