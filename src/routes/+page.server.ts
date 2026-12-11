import { redirect } from '@sveltejs/kit';
import { myContests, openContests } from '#lib/server/contests.ts';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals }) => {
	const v = locals.viewer;
	if (v?.kind === 'login') redirect(303, `/c/${v.contest.slug}`);
	const [open, mine] = await Promise.all([
		openContests(locals.db),
		v?.kind === 'account' ? myContests(locals.db, v.account.id) : []
	]);
	return { open, mine, now: Date.now() };
};
