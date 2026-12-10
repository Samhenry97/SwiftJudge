import { redirect } from '@sveltejs/kit';
import { endSession } from '#lib/server/session.ts';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = () => redirect(303, '/');

export const actions: Actions = {
	default: async ({ locals, cookies }) => {
		const v = locals.viewer;
		if (v) await endSession(locals.db, cookies, v.sessionHash);
		redirect(303, v?.kind === 'login' ? `/c/${v.contest.slug}/login` : '/');
	}
};
