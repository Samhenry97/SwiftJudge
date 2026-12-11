import { fail, redirect } from '@sveltejs/kit';
import { requireSiteAdmin } from '#lib/server/auth.ts';
import { contestFields, createContest, listContests } from '#lib/server/contests.ts';
import { pageFrom, pager } from '#lib/server/paging.ts';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async (event) => {
	requireSiteAdmin(event);
	const paging = pageFrom(event.url);
	const { rows, total } = await listContests(event.locals.db, paging, true);
	return { contests: rows, pager: pager(event.url, paging, total) };
};

export const actions: Actions = {
	createContest: async (event) => {
		const v = requireSiteAdmin(event);
		const db = event.locals.db;
		const { values, error } = await contestFields(db, await event.request.formData());
		if (error) return fail(400, { ...values, contestError: error });
		await createContest(db, v, values);
		redirect(303, `/c/${values.slug}/admin`);
	}
};
