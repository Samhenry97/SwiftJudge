import { fail } from '@sveltejs/kit';
import { desc, eq, sql } from 'drizzle-orm';
import { accounts } from '#lib/server/db/schema.ts';
import { requireSiteAdmin } from '#lib/server/auth.ts';
import { logActivity } from '#lib/server/activity.ts';
import { offsetOf, pageFrom, pager } from '#lib/server/paging.ts';
import { field } from '#lib/server/forms.ts';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async (event) => {
	const me = requireSiteAdmin(event);
	const db = event.locals.db;
	const paging = pageFrom(event.url);
	const [rows, [count]] = await Promise.all([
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
			.orderBy(desc(accounts.createdAt), desc(accounts.id))
			.limit(paging.perPage)
			.offset(offsetOf(paging)),
		db.select({ n: sql<number>`count(*)` }).from(accounts)
	]);
	return {
		accounts: rows,
		pager: pager(event.url, paging, Number(count?.n ?? 0)),
		me: me.account.id
	};
};

export const actions: Actions = {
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
