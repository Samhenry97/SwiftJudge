import { fail, redirect } from '@sveltejs/kit';
import { desc, eq } from 'drizzle-orm';
import { accounts, contests } from '#lib/server/db/schema.ts';
import { requireSiteAdmin } from '#lib/server/auth.ts';
import { logActivity } from '#lib/server/activity.ts';
import { contestSummary, createContest, slugProblem, suggestSlug } from '#lib/server/contests.ts';
import { field } from '#lib/server/forms.ts';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async (event) => {
	const me = requireSiteAdmin(event);
	const db = event.locals.db;
	const [allContests, allAccounts] = await Promise.all([
		db.select(contestSummary).from(contests).orderBy(desc(contests.createdAt)).limit(200),
		db
			.select({
				id: accounts.id,
				username: accounts.username,
				displayName: accounts.displayName,
				email: accounts.email,
				emailVerifiedAt: accounts.emailVerifiedAt,
				isAdmin: accounts.isAdmin,
				createdAt: accounts.createdAt
			})
			.from(accounts)
			.orderBy(desc(accounts.createdAt))
			.limit(200)
	]);
	return { contests: allContests, accounts: allAccounts, me: me.account.id };
};

export const actions: Actions = {
	createContest: async (event) => {
		const v = requireSiteAdmin(event);
		const form = await event.request.formData();
		const name = field(form, 'name', 200).trim();
		const slug = (field(form, 'slug', 100).trim().toLowerCase() || suggestSlug(name)).slice(0, 48);
		const visibility = field(form, 'visibility') === 'open' ? 'open' : 'private';
		const values = { name, slug, visibility };
		if (!name) return fail(400, { ...values, contestError: 'Give the contest a name.' });
		if (name.length > 120)
			return fail(400, { ...values, contestError: 'Use at most 120 characters.' });
		const problem = slugProblem(slug);
		if (problem) return fail(400, { ...values, contestError: problem });
		const db = event.locals.db;
		const [taken] = await db
			.select({ id: contests.id })
			.from(contests)
			.where(eq(contests.slug, slug))
			.limit(1);
		if (taken)
			return fail(400, { ...values, contestError: `Another contest already uses /c/${slug}.` });
		await createContest(db, v, { name, slug, visibility });
		redirect(303, `/c/${slug}/admin`);
	},

	setAdmin: async (event) => {
		const v = requireSiteAdmin(event);
		const form = await event.request.formData();
		const id = field(form, 'id', 40);
		const makeAdmin = field(form, 'admin') === 'true';
		if (id === v.account.id)
			return fail(400, { accountError: "You can't change your own admin access." });
		const db = event.locals.db;
		const [a] = await db.select().from(accounts).where(eq(accounts.id, id)).limit(1);
		if (!a) return fail(404, { accountError: 'No such account.' });
		if (makeAdmin && !a.emailVerifiedAt) {
			return fail(400, {
				accountError: 'Only accounts with a confirmed email can be site admins.'
			});
		}
		await db.update(accounts).set({ isAdmin: makeAdmin }).where(eq(accounts.id, id));
		await logActivity(db, v, {
			action: makeAdmin ? 'account.admin_granted' : 'account.admin_removed',
			target: a.username
		});
		return {};
	}
};
