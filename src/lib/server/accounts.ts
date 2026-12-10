/** Site accounts: creating them, picking free usernames, and what happens at each sign-in. */
import { env } from 'cloudflare:workers';
import { and, eq, isNull, like } from 'drizzle-orm';
import type { Db } from './db/index.ts';
import { accounts, contestStaff } from './db/schema.ts';
import { slugify, USERNAME_MAX, usernameProblem } from '../usernames.ts';

export const normalizeEmail = (email: string) => email.trim().toLowerCase();

export const isEmail = (email: string) =>
	/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) && email.length <= 254;

/** A free username based on `base`: `ada`, then `ada2`, `ada3` and so on. */
export async function freeUsername(db: Db, base: string): Promise<string> {
	let stem = slugify(base).slice(0, USERNAME_MAX - 4) || 'user';
	if (usernameProblem(stem)) stem = `user-${stem}`.replace(/[-.]+$/, '');
	if (usernameProblem(stem)) stem = 'user';
	const taken = new Set(
		(
			await db
				.select({ u: accounts.username })
				.from(accounts)
				.where(like(accounts.username, `${stem}%`))
		).map((r) => r.u)
	);
	if (!taken.has(stem)) return stem;
	for (let i = 2; ; i++) if (!taken.has(`${stem}${i}`)) return `${stem}${i}`;
}

const adminEmails = () =>
	new Set(
		(env.ADMIN_EMAILS ?? '')
			.split(',')
			.map((e: string) => normalizeEmail(e))
			.filter(Boolean)
	);

/**
 * Run at every site account sign-in and email confirmation. A confirmed email listed in
 * ADMIN_EMAILS makes the account a site admin, and staff invites sent to the email are claimed.
 */
export async function afterSignIn(db: Db, accountId: string) {
	const [a] = await db.select().from(accounts).where(eq(accounts.id, accountId)).limit(1);
	if (!a?.email || !a.emailVerifiedAt) return;
	if (!a.isAdmin && adminEmails().has(a.email)) {
		await db.update(accounts).set({ isAdmin: true }).where(eq(accounts.id, a.id));
	}
	const invites = await db
		.select({ id: contestStaff.id })
		.from(contestStaff)
		.where(and(eq(contestStaff.invitedEmail, a.email), isNull(contestStaff.accountId)));
	for (const invite of invites) {
		// Fails if the account already has a role in that contest. The invite then stays unclaimed.
		await db
			.update(contestStaff)
			.set({ accountId: a.id })
			.where(eq(contestStaff.id, invite.id))
			.catch(() => {});
	}
}
