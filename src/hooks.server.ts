import type { Handle } from '@sveltejs/kit/hooks';
import { getDb } from '#lib/server/db/index.ts';
import { readSession, SESSION_COOKIE } from '#lib/server/session.ts';
import { THEME_COOKIE, isTheme } from '#lib/theme.ts';
import { FILTERS_COOKIE, parseFilters, savedLocation } from '#lib/filters.ts';

export const handle: Handle = async ({ event, resolve }) => {
	// A list opened with no query string gets its saved filters before anything loads. In-app
	// links get the same from the root layout, since data requests can't follow a redirect here.
	if (event.request.method === 'GET' && !event.isDataRequest && !event.url.search) {
		const to = savedLocation(parseFilters(event.cookies.get(FILTERS_COOKIE)), event.url);
		if (to) return new Response(null, { status: 307, headers: { location: to } });
	}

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
