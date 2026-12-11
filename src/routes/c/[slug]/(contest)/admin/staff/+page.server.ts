import { fail } from '@sveltejs/kit';
import { and, asc, eq } from 'drizzle-orm';
import { accounts, contestStaff, STAFF_ROLES, type StaffRole } from '#lib/server/db/schema.ts';
import { loadContest, type ContestAccess } from '#lib/server/auth.ts';
import { activityRow } from '#lib/server/activity.ts';
import { isEmail, normalizeEmail, staffTeamUnofficial } from '#lib/server/accounts.ts';
import { field } from '#lib/server/forms.ts';
import { ulid } from '#lib/server/ids.ts';
import type { Actions, PageServerLoad } from './$types';

/** Contest admins add judges and runners. Only site admins add contest admins. */
const addableRoles = (access: ContestAccess): StaffRole[] =>
	access.siteAdmin ? [...STAFF_ROLES] : ['judge', 'runner'];

export const load: PageServerLoad = async (event) => {
	const { contest, access } = await loadContest(event, event.params.slug, 'manage');
	const staff = await event.locals.db
		.select({
			id: contestStaff.id,
			role: contestStaff.role,
			invitedEmail: contestStaff.invitedEmail,
			username: accounts.username,
			displayName: accounts.displayName
		})
		.from(contestStaff)
		.leftJoin(accounts, eq(accounts.id, contestStaff.accountId))
		.where(eq(contestStaff.contestId, contest.id))
		.orderBy(asc(contestStaff.role), asc(contestStaff.createdAt));
	return { staff, roles: addableRoles(access) };
};

export const actions: Actions = {
	add: async (event) => {
		const { contest, access } = await loadContest(event, event.params.slug, 'manage');
		const form = await event.request.formData();
		const who = field(form, 'who', 254).trim();
		const role = field(form, 'role') as StaffRole;
		if (!addableRoles(access).includes(role))
			return fail(403, { who, message: "You can't add that role." });
		if (!who) return fail(400, { who, message: 'Enter an email or a username.' });

		const db = event.locals.db;
		const email = isEmail(who) ? normalizeEmail(who) : null;
		const [account] = await db
			.select({
				id: accounts.id,
				username: accounts.username,
				email: accounts.email,
				verified: accounts.emailVerifiedAt
			})
			.from(accounts)
			.where(email ? eq(accounts.email, email) : eq(accounts.username, who.toLowerCase()))
			.limit(1);
		if (!account && !email)
			return fail(400, { who, message: 'No account has that username. Try their email.' });

		// Unconfirmed emails don't count: the account may not belong to whoever owns the address.
		const accountId = account && (!email || account.verified) ? account.id : null;
		const existing = await db
			.select({ id: contestStaff.id })
			.from(contestStaff)
			.where(
				and(
					eq(contestStaff.contestId, contest.id),
					accountId ? eq(contestStaff.accountId, accountId) : eq(contestStaff.invitedEmail, email!)
				)
			)
			.limit(1);
		if (existing.length)
			return fail(400, { who, message: 'They already have a role in this contest.' });

		await db.batch([
			db.insert(contestStaff).values({
				id: ulid(),
				contestId: contest.id,
				accountId,
				invitedEmail: accountId ? (account?.email ?? null) : email,
				role,
				addedBy:
					event.locals.viewer!.kind === 'account'
						? event.locals.viewer!.account.id
						: event.locals.viewer!.login.id
			}),
			activityRow(db, event.locals.viewer, {
				contestId: contest.id,
				action: 'staff.added',
				target: accountId ? account!.username : email,
				details: { role }
			})
		]);
		if (accountId) await staffTeamUnofficial(db, contest.id, accountId);
		return { added: accountId ? account!.username : email, pending: !accountId };
	},

	remove: async (event) => {
		const { contest, access } = await loadContest(event, event.params.slug, 'manage');
		const id = field(await event.request.formData(), 'id', 40);
		const db = event.locals.db;
		const [row] = await db
			.select({
				id: contestStaff.id,
				role: contestStaff.role,
				accountId: contestStaff.accountId,
				invitedEmail: contestStaff.invitedEmail,
				username: accounts.username
			})
			.from(contestStaff)
			.leftJoin(accounts, eq(accounts.id, contestStaff.accountId))
			.where(and(eq(contestStaff.contestId, contest.id), eq(contestStaff.id, id)))
			.limit(1);
		if (!row || !addableRoles(access).includes(row.role))
			return fail(403, { message: "You can't remove them." });
		const v = event.locals.viewer;
		if (v?.kind === 'account' && row.accountId === v.account.id) {
			return fail(400, { message: "You can't remove yourself." });
		}
		await db.batch([
			db.delete(contestStaff).where(eq(contestStaff.id, row.id)),
			activityRow(db, v, {
				contestId: contest.id,
				action: 'staff.removed',
				target: row.username ?? row.invitedEmail,
				details: { role: row.role }
			})
		]);
		return {};
	}
};
