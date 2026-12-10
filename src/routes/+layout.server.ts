import { takeFlash } from '#lib/server/flash.ts';
import type { LayoutServerLoad } from './$types';

export const load: LayoutServerLoad = ({ locals, cookies }) => {
	const v = locals.viewer;
	return {
		flash: takeFlash(cookies),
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
