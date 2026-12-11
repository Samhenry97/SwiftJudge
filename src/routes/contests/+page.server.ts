import { redirect } from '@sveltejs/kit';
import { env } from 'cloudflare:workers';
import { contestList } from '#lib/server/contests.ts';
import { pageFrom, pager } from '#lib/server/paging.ts';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals, url }) => {
	const v = locals.viewer;
	if (v?.kind === 'login') redirect(303, `/c/${v.contest.slug}`);
	const now = Date.now();
	const paging = pageFrom(url, 'page');
	const list = await contestList(
		locals.db,
		v?.kind === 'account' ? v.account.id : null,
		paging,
		now,
		{ env }
	);
	return { contests: list.rows, pager: pager(url, paging, list.total), now };
};
