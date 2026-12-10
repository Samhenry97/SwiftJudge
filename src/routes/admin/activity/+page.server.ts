import { requireSiteAdmin } from '#lib/server/auth.ts';
import { ACTIONS, listActivity } from '#lib/server/activity.ts';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async (event) => {
	requireSiteAdmin(event);
	const q = event.url.searchParams;
	const filter = { action: q.get('action') ?? '', actor: q.get('actor') ?? '' };
	const log = await listActivity(event.locals.db, {
		...filter,
		before: q.get('before') ?? undefined
	});
	return { ...log, filter, actions: ACTIONS };
};
