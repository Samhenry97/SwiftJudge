/**
 * Profile pictures, stored in R2 and served from our own domain, so pages never load images from
 * Google or GitHub and show them our visitors' IPs.
 *
 * A picture comes from Google, GitHub or your own upload. See accounts.avatarProvider for which
 * sign-ins refresh it.
 */
import { env } from 'cloudflare:workers';
import { and, eq } from 'drizzle-orm';
import type { Db } from './db/index.ts';
import { accountIdentities, accounts } from './db/schema.ts';
import { sha256Hex } from './ids.ts';
import type { Provider } from './oauth.ts';

export const MAX_UPLOAD_BYTES = 2_000_000;
const SIZE = 256;

type Source = Provider | 'upload';

export const avatarUrl = (key: string | null) => (key ? `/${key}` : null);

/** The image type from the file's first bytes. Never trust the name or the browser's label. */
function imageType(b: Uint8Array): string | null {
	if (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return 'image/png';
	if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg';
	if (b[0] === 0x47 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x38) return 'image/gif';
	const ascii = (from: number, to: number) => String.fromCharCode(...b.subarray(from, to));
	if (b.length > 12 && ascii(0, 4) === 'RIFF' && ascii(8, 12) === 'WEBP') return 'image/webp';
	return null;
}

/** Only fetch from the hosts Google and GitHub serve pictures from. */
function pictureUrl(raw: string): URL | null {
	let url: URL;
	try {
		url = new URL(raw);
	} catch {
		return null;
	}
	if (url.protocol !== 'https:') return null;
	if (url.hostname === 'avatars.githubusercontent.com') {
		url.searchParams.set('s', String(SIZE));
		return url;
	}
	if (url.hostname.endsWith('.googleusercontent.com')) {
		// Google sizes pictures with a suffix like "=s96-c".
		url.pathname = url.pathname.replace(/=s\d+(-c)?$/, '') + `=s${SIZE}-c`;
		return url;
	}
	return null;
}

async function fetchPicture(raw: string | null): Promise<Uint8Array<ArrayBuffer> | null> {
	const url = raw ? pictureUrl(raw) : null;
	if (!url) return null;
	const res = await fetch(url, { headers: { 'user-agent': 'SwiftJudge' } });
	if (!res.ok) return null;
	const bytes = new Uint8Array(await res.arrayBuffer());
	return bytes.length <= MAX_UPLOAD_BYTES ? bytes : null;
}

async function current(db: Db, accountId: string) {
	const [a] = await db
		.select({ key: accounts.avatarKey, source: accounts.avatarProvider })
		.from(accounts)
		.where(eq(accounts.id, accountId))
		.limit(1);
	return a ?? null;
}

/** Store a picture and point the account at it. Returns false if the bytes aren't an image. */
async function store(db: Db, accountId: string, bytes: Uint8Array<ArrayBuffer>, source: Source) {
	const type = imageType(bytes);
	if (!type) return false;
	const old = await current(db, accountId);
	// The key changes when the picture does, so browsers can cache each one forever.
	const key = `avatars/${accountId}/${(await sha256Hex(bytes)).slice(0, 16)}`;
	if (key !== old?.key) await env.FILES.put(key, bytes, { httpMetadata: { contentType: type } });
	await db
		.update(accounts)
		.set({ avatarKey: key, avatarProvider: source })
		.where(eq(accounts.id, accountId));
	if (old?.key && old.key !== key) await env.FILES.delete(old.key);
	return true;
}

/**
 * After a Google or GitHub sign-in or link: remember the provider's picture, and use it if the
 * account has none yet or already uses this provider's. Failures never stop a sign-in.
 */
export async function syncAvatar(
	db: Db,
	accountId: string,
	provider: Provider,
	picture: string | null
) {
	try {
		await db
			.update(accountIdentities)
			.set({ picture })
			.where(
				and(eq(accountIdentities.accountId, accountId), eq(accountIdentities.provider, provider))
			);
		const a = await current(db, accountId);
		if (!a || (a.source !== null && a.source !== provider)) return;
		const bytes = await fetchPicture(picture);
		if (bytes) await store(db, accountId, bytes, provider);
	} catch (e) {
		console.error('avatar sync failed', e);
	}
}

/** Switch to a linked provider's picture. Returns false if there isn't one we can use. */
export async function useProviderAvatar(db: Db, accountId: string, provider: Provider) {
	const [identity] = await db
		.select({ picture: accountIdentities.picture })
		.from(accountIdentities)
		.where(
			and(eq(accountIdentities.accountId, accountId), eq(accountIdentities.provider, provider))
		)
		.limit(1);
	const bytes = identity ? await fetchPicture(identity.picture).catch(() => null) : null;
	return bytes ? store(db, accountId, bytes, provider) : false;
}

/** Your own picture. Returns an error message, or null when it worked. */
export async function uploadAvatar(db: Db, accountId: string, file: File): Promise<string | null> {
	if (file.size === 0) return 'Choose a picture first.';
	if (file.size > MAX_UPLOAD_BYTES) return 'Use a picture under 2 MB.';
	const bytes = new Uint8Array(await file.arrayBuffer());
	return (await store(db, accountId, bytes, 'upload'))
		? null
		: 'Use a PNG, JPEG, GIF or WebP picture.';
}

/** Remove the picture. Sign-ins won't bring it back. */
export async function removeAvatar(db: Db, accountId: string) {
	const a = await current(db, accountId);
	await db
		.update(accounts)
		.set({ avatarKey: null, avatarProvider: 'none' })
		.where(eq(accounts.id, accountId));
	if (a?.key) await env.FILES.delete(a.key);
}

/** When a provider is unlinked, its picture goes with it. */
export async function dropAvatar(db: Db, accountId: string, provider: Provider) {
	const a = await current(db, accountId);
	if (!a?.key || a.source !== provider) return;
	await db
		.update(accounts)
		.set({ avatarKey: null, avatarProvider: null })
		.where(eq(accounts.id, accountId));
	await env.FILES.delete(a.key);
}
