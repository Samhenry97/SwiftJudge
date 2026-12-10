/** What happens after Google or GitHub confirms who someone is. */
import type { RequestEvent } from '@sveltejs/kit';
import { and, eq } from 'drizzle-orm';
import { accountIdentities, accounts } from './db/schema.ts';
import { afterSignIn, freeUsername } from './accounts.ts';
import { syncAvatar } from './avatars.ts';
import { ulid } from './ids.ts';
import { PROVIDER_NAMES, type Profile } from './oauth.ts';
import { endAccountSessions, endSession, startSession } from './session.ts';

export type OAuthOutcome = { ok: true; linked: boolean } | { ok: false; message: string };

/**
 * Signed in already: link this identity to the account.
 * Otherwise sign in to the account the identity belongs to, or the account with the same
 * confirmed email, or a new account.
 */
export async function completeOAuth(event: RequestEvent, profile: Profile): Promise<OAuthOutcome> {
	const { db, viewer } = event.locals;
	const name = PROVIDER_NAMES[profile.provider];
	const [identity] = await db
		.select()
		.from(accountIdentities)
		.where(
			and(
				eq(accountIdentities.provider, profile.provider),
				eq(accountIdentities.providerUserId, profile.providerUserId)
			)
		)
		.limit(1);

	if (viewer?.kind === 'account') {
		if (identity && identity.accountId !== viewer.account.id) {
			return {
				ok: false,
				message: `That ${name} account is already linked to another SwiftJudge account.`
			};
		}
		if (!identity) {
			const [existing] = await db
				.select()
				.from(accountIdentities)
				.where(
					and(
						eq(accountIdentities.accountId, viewer.account.id),
						eq(accountIdentities.provider, profile.provider)
					)
				)
				.limit(1);
			if (existing) return { ok: false, message: `You already have a ${name} account linked.` };
			await db.insert(accountIdentities).values({
				accountId: viewer.account.id,
				provider: profile.provider,
				providerUserId: profile.providerUserId
			});
		}
		await syncAvatar(db, viewer.account.id, profile.provider, profile.picture);
		return { ok: true, linked: true };
	}

	let accountId = identity?.accountId;

	if (!accountId && profile.email) {
		const [byEmail] = await db
			.select()
			.from(accounts)
			.where(eq(accounts.email, profile.email))
			.limit(1);
		if (byEmail) {
			// The provider vouches for this email. If the account never confirmed it, whoever made
			// that account may not own the address, so their password and sessions go.
			if (!byEmail.emailVerifiedAt) {
				await db
					.update(accounts)
					.set({ emailVerifiedAt: Date.now(), passwordHash: null })
					.where(eq(accounts.id, byEmail.id));
				await endAccountSessions(db, byEmail.id);
			}
			const [sameProvider] = await db
				.select()
				.from(accountIdentities)
				.where(
					and(
						eq(accountIdentities.accountId, byEmail.id),
						eq(accountIdentities.provider, profile.provider)
					)
				)
				.limit(1);
			if (sameProvider) {
				return {
					ok: false,
					message: `The SwiftJudge account for ${profile.email} is linked to a different ${name} account.`
				};
			}
			await db.insert(accountIdentities).values({
				accountId: byEmail.id,
				provider: profile.provider,
				providerUserId: profile.providerUserId
			});
			accountId = byEmail.id;
		}
	}

	if (!accountId) {
		accountId = ulid();
		await db.batch([
			db.insert(accounts).values({
				id: accountId,
				username: await freeUsername(db, profile.handle),
				displayName: profile.name.slice(0, 80),
				email: profile.email,
				emailVerifiedAt: profile.email ? Date.now() : null
			}),
			db.insert(accountIdentities).values({
				accountId,
				provider: profile.provider,
				providerUserId: profile.providerUserId
			})
		]);
	}

	if (viewer) await endSession(db, event.cookies, viewer.sessionHash);
	await startSession(db, event.cookies, { accountId }, event.request.headers.get('user-agent'));
	await afterSignIn(db, accountId);
	await syncAvatar(db, accountId, profile.provider, profile.picture);
	return { ok: true, linked: false };
}
