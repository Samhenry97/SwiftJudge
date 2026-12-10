/**
 * Sessions: a random token in an HttpOnly cookie, stored only as its SHA-256 hash.
 * Site account and contest login sessions both last 30 days from last use. A contest login's
 * session also ends when its contest closes, the login is disabled, or its password is reset.
 */
import type { Cookies } from '@sveltejs/kit';
import { and, eq, gt, ne } from 'drizzle-orm';
import { dev } from '$app/env';
import type { Db } from './db/index.ts';
import { accounts, contestLogins, contests, sessions } from './db/schema.ts';
import { avatarUrl } from './avatars.ts';
import type { ContestRole } from './db/schema.ts';
import { randomToken, sha256Hex } from './ids.ts';

export const SESSION_COOKIE = 'sj_session';
const DAY = 86_400_000;
const LIFETIME = 30 * DAY;

export type AccountViewer = {
	kind: 'account';
	sessionHash: string;
	account: {
		id: string;
		username: string;
		displayName: string;
		email: string | null;
		emailVerified: boolean;
		isAdmin: boolean;
		hasPassword: boolean;
		/** Same-origin URL of the profile picture. */
		avatar: string | null;
	};
};

export type LoginViewer = {
	kind: 'login';
	sessionHash: string;
	login: { id: string; contestId: string; role: ContestRole; username: string };
	contest: { id: string; slug: string; name: string; visibility: 'open' | 'private' };
};

export type Viewer = AccountViewer | LoginViewer;

export type SessionOwner = { accountId: string } | { contestLoginId: string };

export async function startSession(
	db: Db,
	cookies: Cookies,
	owner: SessionOwner,
	userAgent: string | null
) {
	const token = randomToken();
	const now = Date.now();
	await db.insert(sessions).values({
		tokenHash: await sha256Hex(token),
		accountId: 'accountId' in owner ? owner.accountId : null,
		contestLoginId: 'contestLoginId' in owner ? owner.contestLoginId : null,
		lastSeenAt: now,
		expiresAt: now + LIFETIME,
		userAgent: userAgent?.slice(0, 300) ?? null
	});
	cookies.set(SESSION_COOKIE, token, {
		path: '/',
		httpOnly: true,
		secure: !dev,
		sameSite: 'lax',
		maxAge: LIFETIME / 1000
	});
}

/** Look up the viewer for a session cookie, or null if it's unknown, expired or no longer valid. */
export async function readSession(db: Db, token: string): Promise<Viewer | null> {
	const hash = await sha256Hex(token);
	const now = Date.now();
	const [row] = await db
		.select({
			session: sessions,
			account: accounts,
			login: contestLogins,
			contest: contests
		})
		.from(sessions)
		.leftJoin(accounts, eq(accounts.id, sessions.accountId))
		.leftJoin(contestLogins, eq(contestLogins.id, sessions.contestLoginId))
		.leftJoin(contests, eq(contests.id, contestLogins.contestId))
		.where(and(eq(sessions.tokenHash, hash), gt(sessions.expiresAt, now)))
		.limit(1);
	if (!row) return null;

	let viewer: Viewer | null = null;
	if (row.account) {
		const a = row.account;
		viewer = {
			kind: 'account',
			sessionHash: hash,
			account: {
				id: a.id,
				username: a.username,
				displayName: a.displayName,
				email: a.email,
				emailVerified: a.emailVerifiedAt !== null,
				isAdmin: a.isAdmin,
				hasPassword: a.passwordHash !== null,
				avatar: avatarUrl(a.avatarKey)
			}
		};
	} else if (row.login && row.contest && !row.login.disabledAt && row.contest.state !== 'closed') {
		viewer = {
			kind: 'login',
			sessionHash: hash,
			login: {
				id: row.login.id,
				contestId: row.login.contestId,
				role: row.login.role,
				username: row.login.username
			},
			contest: {
				id: row.contest.id,
				slug: row.contest.slug,
				name: row.contest.name,
				visibility: row.contest.visibility
			}
		};
	}
	if (!viewer) {
		await db.delete(sessions).where(eq(sessions.tokenHash, hash));
		return null;
	}

	// Slide the expiry forward at most once a day, so most requests don't write.
	if (now - row.session.lastSeenAt > DAY) {
		await db
			.update(sessions)
			.set({ lastSeenAt: now, expiresAt: now + LIFETIME })
			.where(eq(sessions.tokenHash, hash));
	}
	return viewer;
}

export async function endSession(db: Db, cookies: Cookies, sessionHash: string) {
	await db.delete(sessions).where(eq(sessions.tokenHash, sessionHash));
	cookies.delete(SESSION_COOKIE, { path: '/' });
}

/** Sign an account out everywhere, optionally keeping one session. */
export async function endAccountSessions(db: Db, accountId: string, keepHash?: string) {
	await db
		.delete(sessions)
		.where(
			keepHash
				? and(eq(sessions.accountId, accountId), ne(sessions.tokenHash, keepHash))
				: eq(sessions.accountId, accountId)
		);
}

export async function endLoginSessions(db: Db, contestLoginId: string) {
	await db.delete(sessions).where(eq(sessions.contestLoginId, contestLoginId));
}
