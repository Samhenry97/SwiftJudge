/** A one-time message carried across a redirect in a short-lived cookie. */
import type { Cookies } from '@sveltejs/kit';
import { dev } from '$app/env';

const COOKIE = 'sj_flash';

export type Flash = { kind: 'notice' | 'error'; text: string };

export function setFlash(cookies: Cookies, flash: Flash) {
	cookies.set(COOKIE, JSON.stringify(flash), {
		path: '/',
		httpOnly: true,
		secure: !dev,
		sameSite: 'lax',
		maxAge: 60
	});
}

export function takeFlash(cookies: Cookies): Flash | null {
	const raw = cookies.get(COOKIE);
	if (!raw) return null;
	cookies.delete(COOKIE, { path: '/' });
	try {
		const f = JSON.parse(raw) as Flash;
		return (f.kind === 'notice' || f.kind === 'error') && typeof f.text === 'string' ? f : null;
	} catch {
		return null;
	}
}
