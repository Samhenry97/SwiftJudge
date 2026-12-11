import { activeContest } from '#lib/server/contests.ts';
import { takeFlash } from '#lib/server/flash.ts';
import type { LayoutServerLoad } from './$types';

export const load: LayoutServerLoad = async ({ locals, cookies }) => {
	const v = locals.viewer;
	return {
		flash: takeFlash(cookies),
		// A contest you're in that's running now, so site pages can take you back to it.
		activeContest:
			v?.kind === 'account' ? await activeContest(locals.db, v.account.id, Date.now()) : null,
		viewer:
			v?.kind === 'account'
				? {
						kind: 'account' as const,
						username: v.account.username,
						displayName: v.account.displayName,
						isAdmin: v.account.isAdmin,
						avatar: v.account.avatar
					}
				: v?.kind === 'login'
					? {
							kind: 'login' as const,
							username: v.login.username,
							role: v.login.role,
							contestSlug: v.contest.slug,
							contestName: v.contest.name
						}
					: null
	};
};
