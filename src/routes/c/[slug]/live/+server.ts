import { error, json } from '@sveltejs/kit';
import { env } from 'cloudflare:workers';
import { loadContest } from '#lib/server/auth.ts';
import { liveTicket, viewFor } from '#lib/server/live-views.ts';
import type { RequestHandler } from './$types';

/**
 * A fresh socket address for the board, for reconnects. `?feed=1` asks for the smaller feed that
 * team pages use. It only ever narrows what the view gets, so the browser may choose it.
 */
export const GET: RequestHandler = async (event) => {
	const { contest, access } = await loadContest(event, event.params.slug);
	const view = await viewFor(event.locals.db, event.locals.viewer, contest, access);
	if (!view) error(403, "You don't have access to this board.");
	return json(
		{
			socket: await liveTicket(env, contest.id, {
				...view,
				feed: event.url.searchParams.get('feed') === '1'
			})
		},
		{ headers: { 'cache-control': 'private, no-store' } }
	);
};
