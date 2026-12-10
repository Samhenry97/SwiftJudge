import type { Handle } from '@sveltejs/kit/hooks';
import { getDb } from '#lib/server/db/index.ts';
import { readSession, SESSION_COOKIE } from '#lib/server/session.ts';
import { THEME_COOKIE, isTheme } from '#lib/theme.ts';

export const handle: Handle = async ({ event, resolve }) => {
	const db = getDb();
	event.locals.db = db;
	event.locals.viewer = null;

	const token = event.cookies.get(SESSION_COOKIE);
	if (token) {
		event.locals.viewer = await readSession(db, token);
		if (!event.locals.viewer) event.cookies.delete(SESSION_COOKIE, { path: '/' });
	}

	const saved = event.cookies.get(THEME_COOKIE);
	const theme = saved && isTheme(saved) ? saved : '';

	const response = await resolve(event, {
		transformPageChunk: ({ html }) => html.replace('%sj.theme%', theme)
	});
	response.headers.set('x-content-type-options', 'nosniff');
	response.headers.set('referrer-policy', 'strict-origin-when-cross-origin');
	response.headers.set('x-frame-options', 'DENY');
	// Signed-in pages are private. Routes that set their own caching, like pictures, keep it.
	if (event.locals.viewer && !response.headers.has('cache-control'))
		response.headers.set('cache-control', 'private, no-store');
	return response;
};
