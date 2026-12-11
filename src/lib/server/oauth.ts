/**
 * Google and GitHub sign-in: OAuth 2 authorization code flow with PKCE (S256).
 * The state, PKCE verifier and where to go next live in a short-lived HttpOnly cookie.
 */
import { env } from 'cloudflare:workers';
import type { Cookies } from '@sveltejs/kit';
import { dev } from '$app/env';
import { randomToken } from './ids.ts';

export const PROVIDERS = ['google', 'github'] as const;
export type Provider = (typeof PROVIDERS)[number];
export const isProvider = (p: string): p is Provider =>
	(PROVIDERS as readonly string[]).includes(p);

export const PROVIDER_NAMES: Record<Provider, string> = { google: 'Google', github: 'GitHub' };

const CONFIG = {
	google: {
		authorize: 'https://accounts.google.com/o/oauth2/v2/auth',
		token: 'https://oauth2.googleapis.com/token',
		scopes: ['openid', 'email', 'profile']
	},
	github: {
		authorize: 'https://github.com/login/oauth/authorize',
		token: 'https://github.com/login/oauth/access_token',
		scopes: ['read:user', 'user:email']
	}
} as const;

const STATE_COOKIE = 'sj_oauth';

function credentials(provider: Provider) {
	const id = provider === 'google' ? env.GOOGLE_CLIENT_ID : env.GITHUB_CLIENT_ID;
	const secret = provider === 'google' ? env.GOOGLE_CLIENT_SECRET : env.GITHUB_CLIENT_SECRET;
	return id && secret ? { id, secret } : null;
}

export const providerConfigured = (provider: Provider) => credentials(provider) !== null;

const redirectUri = (origin: string, provider: Provider) => `${origin}/auth/${provider}/callback`;

async function challengeFor(verifier: string) {
	const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier));
	return btoa(String.fromCharCode(...new Uint8Array(digest)))
		.replaceAll('+', '-')
		.replaceAll('/', '_')
		.replace(/=+$/, '');
}

type Pending = { provider: Provider; state: string; verifier: string; next: string };

/** The URL to send the browser to. Sets the state cookie. */
export async function startOAuth(
	cookies: Cookies,
	origin: string,
	provider: Provider,
	next: string
): Promise<string | null> {
	const creds = credentials(provider);
	if (!creds) return null;
	const pending: Pending = { provider, state: randomToken(), verifier: randomToken(), next };
	cookies.set(STATE_COOKIE, JSON.stringify(pending), {
		path: '/auth',
		httpOnly: true,
		secure: !dev,
		sameSite: 'lax',
		maxAge: 600
	});
	const url = new URL(CONFIG[provider].authorize);
	url.searchParams.set('client_id', creds.id);
	url.searchParams.set('redirect_uri', redirectUri(origin, provider));
	url.searchParams.set('response_type', 'code');
	url.searchParams.set('scope', CONFIG[provider].scopes.join(' '));
	url.searchParams.set('state', pending.state);
	url.searchParams.set('code_challenge', await challengeFor(pending.verifier));
	url.searchParams.set('code_challenge_method', 'S256');
	if (provider === 'google') url.searchParams.set('prompt', 'select_account');
	return url.toString();
}

export type Profile = {
	provider: Provider;
	providerUserId: string;
	/** Lowercase, and only if the provider says it's verified. */
	email: string | null;
	name: string;
	/** A starting point for a username. */
	handle: string;
	/** The provider's profile picture URL, if any. */
	picture: string | null;
};

export class OAuthError extends Error {}

/** Finish the flow: check state, swap the code for a token, and read the profile. */
export async function finishOAuth(
	cookies: Cookies,
	url: URL,
	provider: Provider
): Promise<{ profile: Profile; next: string }> {
	const raw = cookies.get(STATE_COOKIE);
	cookies.delete(STATE_COOKIE, { path: '/auth' });
	let pending: Pending | null = null;
	try {
		pending = raw ? (JSON.parse(raw) as Pending) : null;
	} catch {
		pending = null;
	}
	const code = url.searchParams.get('code');
	if (url.searchParams.get('error')) throw new OAuthError('Sign-in was cancelled.');
	if (
		!pending ||
		pending.provider !== provider ||
		pending.state !== url.searchParams.get('state') ||
		!code
	) {
		throw new OAuthError('That sign-in link expired. Try again.');
	}
	const creds = credentials(provider);
	if (!creds) throw new OAuthError(`${PROVIDER_NAMES[provider]} sign-in isn't set up yet.`);

	const tokenRes = await fetch(CONFIG[provider].token, {
		method: 'POST',
		headers: { 'content-type': 'application/x-www-form-urlencoded', accept: 'application/json' },
		body: new URLSearchParams({
			client_id: creds.id,
			client_secret: creds.secret,
			code,
			code_verifier: pending.verifier,
			grant_type: 'authorization_code',
			redirect_uri: redirectUri(url.origin, provider)
		})
	});
	const tokens = (await tokenRes.json().catch(() => ({}))) as { access_token?: string };
	if (!tokenRes.ok || !tokens.access_token) {
		console.error('oauth token exchange failed', provider, tokenRes.status, tokens);
		throw new OAuthError(`${PROVIDER_NAMES[provider]} didn't accept the sign-in. Try again.`);
	}
	const profile =
		provider === 'google'
			? await googleProfile(tokens.access_token)
			: await githubProfile(tokens.access_token);
	return { profile, next: pending.next };
}

async function googleProfile(token: string): Promise<Profile> {
	const res = await fetch('https://openidconnect.googleapis.com/v1/userinfo', {
		headers: { authorization: `Bearer ${token}` }
	});
	if (!res.ok) throw new OAuthError("Couldn't read your Google profile. Try again.");
	const u = (await res.json()) as {
		sub: string;
		email?: string;
		email_verified?: boolean;
		name?: string;
		picture?: string;
	};
	const email = u.email && u.email_verified ? u.email.toLowerCase() : null;
	return {
		provider: 'google',
		providerUserId: u.sub,
		email,
		name: u.name || email?.split('@')[0] || 'New user',
		handle: email?.split('@')[0] ?? u.name ?? 'user',
		picture: u.picture ?? null
	};
}

async function githubProfile(token: string): Promise<Profile> {
	const headers = {
		authorization: `Bearer ${token}`,
		accept: 'application/vnd.github+json',
		'user-agent': 'SwiftJudge'
	};
	const [userRes, emailsRes] = await Promise.all([
		fetch('https://api.github.com/user', { headers }),
		fetch('https://api.github.com/user/emails', { headers })
	]);
	if (!userRes.ok) throw new OAuthError("Couldn't read your GitHub profile. Try again.");
	const u = (await userRes.json()) as {
		id: number;
		login: string;
		name?: string | null;
		avatar_url?: string;
	};
	const emails = emailsRes.ok
		? ((await emailsRes.json()) as { email: string; primary: boolean; verified: boolean }[])
		: [];
	const primary = emails.find((e) => e.primary && e.verified);
	return {
		provider: 'github',
		providerUserId: String(u.id),
		email: primary ? primary.email.toLowerCase() : null,
		name: u.name || u.login,
		handle: u.login,
		picture: u.avatar_url ?? null
	};
}

/**
 * Only allow redirects back into this site. Browsers drop tabs and newlines from URLs and treat
 * a backslash like a slash, so `/\t/evil.com` would leave the site. Those are refused, and the
 * result must parse to this site's own origin.
 */
export function safeNext(next: string | null | undefined, fallback = '/'): string {
	if (!next || !next.startsWith('/') || /[\\\x00-\x1f\x7f]/.test(next)) return fallback;
	const base = 'https://swiftjudge.invalid';
	try {
		const u = new URL(next, base);
		if (u.origin !== base) return fallback;
		return u.pathname + u.search + u.hash;
	} catch {
		return fallback;
	}
}
