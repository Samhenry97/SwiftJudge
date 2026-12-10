import { fail } from '@sveltejs/kit';
import { and, desc, eq, ne } from 'drizzle-orm';
import { accountIdentities, accounts, sessions } from '#lib/server/db/schema.ts';
import { requireAccount } from '#lib/server/auth.ts';
import { dropAvatar, removeAvatar, uploadAvatar, useProviderAvatar } from '#lib/server/avatars.ts';
import { field } from '#lib/server/forms.ts';
import { isProvider, PROVIDER_NAMES, providerConfigured } from '#lib/server/oauth.ts';
import { hashPassword, passwordProblem, verifyPassword } from '#lib/server/password.ts';
import { endAccountSessions } from '#lib/server/session.ts';
import { usernameProblem } from '#lib/usernames.ts';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async (event) => {
	const v = requireAccount(event);
	const db = event.locals.db;
	const [identities, list, [pic]] = await Promise.all([
		db
			.select({ provider: accountIdentities.provider, picture: accountIdentities.picture })
			.from(accountIdentities)
			.where(eq(accountIdentities.accountId, v.account.id)),
		db
			.select({
				tokenHash: sessions.tokenHash,
				createdAt: sessions.createdAt,
				lastSeenAt: sessions.lastSeenAt,
				userAgent: sessions.userAgent
			})
			.from(sessions)
			.where(eq(sessions.accountId, v.account.id))
			.orderBy(desc(sessions.lastSeenAt)),
		db
			.select({ provider: accounts.avatarProvider })
			.from(accounts)
			.where(eq(accounts.id, v.account.id))
			.limit(1)
	]);
	return {
		account: v.account,
		linked: identities.map((i) => i.provider),
		picture: {
			source: pic?.provider ?? null,
			// Linked providers with a picture you could switch to.
			providers: identities.filter((i) => i.picture).map((i) => i.provider)
		},
		providers: { google: providerConfigured('google'), github: providerConfigured('github') },
		sessions: list.map((s) => ({
			// The first 16 characters of the hash are enough to pick one out.
			id: s.tokenHash.slice(0, 16),
			current: s.tokenHash === v.sessionHash,
			createdAt: s.createdAt,
			lastSeenAt: s.lastSeenAt,
			userAgent: s.userAgent
		}))
	};
};

export const actions: Actions = {
	profile: async (event) => {
		const v = requireAccount(event);
		const form = await event.request.formData();
		const displayName = field(form, 'displayName', 200).trim();
		const username = field(form, 'username', 64).trim().toLowerCase();
		if (!displayName) return fail(400, { profile: 'Enter a name.' });
		if (displayName.length > 80)
			return fail(400, { profile: 'Use at most 80 characters for your name.' });
		const problem = usernameProblem(username);
		if (problem) return fail(400, { profile: problem });
		const db = event.locals.db;
		if (username !== v.account.username) {
			const [taken] = await db
				.select({ id: accounts.id })
				.from(accounts)
				.where(eq(accounts.username, username))
				.limit(1);
			if (taken) return fail(400, { profile: 'That username is taken.' });
		}
		await db.update(accounts).set({ displayName, username }).where(eq(accounts.id, v.account.id));
		return { profileSaved: true };
	},

	password: async (event) => {
		const v = requireAccount(event);
		const form = await event.request.formData();
		const current = field(form, 'current', 200);
		const next = field(form, 'password', 200);
		const db = event.locals.db;
		const [a] = await db.select().from(accounts).where(eq(accounts.id, v.account.id)).limit(1);
		if (a.passwordHash && !(await verifyPassword(current, a.passwordHash))) {
			return fail(400, { password: 'Your current password is wrong.' });
		}
		if (!a.email || !a.emailVerifiedAt) {
			return fail(400, { password: 'Add a confirmed email before setting a password.' });
		}
		const problem = passwordProblem(next, a.username, a.email);
		if (problem) return fail(400, { password: problem });
		await db
			.update(accounts)
			.set({ passwordHash: await hashPassword(next) })
			.where(eq(accounts.id, a.id));
		await endAccountSessions(db, a.id, v.sessionHash);
		return { passwordSaved: true };
	},

	unlink: async (event) => {
		const v = requireAccount(event);
		const provider = field(await event.request.formData(), 'provider', 20);
		if (!isProvider(provider)) return fail(400, { linkError: 'Unknown sign-in method.' });
		const db = event.locals.db;
		const others = await db
			.select({ provider: accountIdentities.provider })
			.from(accountIdentities)
			.where(
				and(eq(accountIdentities.accountId, v.account.id), ne(accountIdentities.provider, provider))
			);
		if (!v.account.hasPassword && others.length === 0) {
			return fail(400, {
				linkError: `Set a password or link another sign-in method before you unlink ${PROVIDER_NAMES[provider]}.`
			});
		}
		await db
			.delete(accountIdentities)
			.where(
				and(eq(accountIdentities.accountId, v.account.id), eq(accountIdentities.provider, provider))
			);
		await dropAvatar(db, v.account.id, provider);
		return { unlinked: PROVIDER_NAMES[provider] };
	},

	pictureUpload: async (event) => {
		const v = requireAccount(event);
		const file = (await event.request.formData()).get('picture');
		if (!(file instanceof File)) return fail(400, { picture: 'Choose a picture first.' });
		const problem = await uploadAvatar(event.locals.db, v.account.id, file);
		if (problem) return fail(400, { picture: problem });
		return {};
	},

	pictureUse: async (event) => {
		const v = requireAccount(event);
		const provider = field(await event.request.formData(), 'provider', 20);
		if (!isProvider(provider)) return fail(400, { picture: 'Unknown sign-in method.' });
		if (!(await useProviderAvatar(event.locals.db, v.account.id, provider))) {
			return fail(400, {
				picture: `Couldn't get your ${PROVIDER_NAMES[provider]} picture. Sign in with ${PROVIDER_NAMES[provider]} again, then try once more.`
			});
		}
		return {};
	},

	pictureRemove: async (event) => {
		const v = requireAccount(event);
		await removeAvatar(event.locals.db, v.account.id);
		return {};
	},

	endSession: async (event) => {
		const v = requireAccount(event);
		const id = field(await event.request.formData(), 'id', 16);
		const db = event.locals.db;
		const mine = await db
			.select({ tokenHash: sessions.tokenHash })
			.from(sessions)
			.where(eq(sessions.accountId, v.account.id));
		const match = mine.find((s) => s.tokenHash.startsWith(id) && s.tokenHash !== v.sessionHash);
		if (id.length === 16 && match)
			await db.delete(sessions).where(eq(sessions.tokenHash, match.tokenHash));
		return {};
	},

	endOthers: async (event) => {
		const v = requireAccount(event);
		await endAccountSessions(event.locals.db, v.account.id, v.sessionHash);
		return {};
	}
};
