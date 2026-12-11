import { error, json } from '@sveltejs/kit';
import { env } from 'cloudflare:workers';
import { loadContest } from '#lib/server/auth.ts';
import { liveTicket, viewFor } from '#lib/server/live-views.ts';
import type { RequestHandler } from './$types';

/** A fresh socket address for the board, for reconnects. */
export const GET: RequestHandler = async (event) => {
	const { contest, access } = await loadContest(event, event.params.slug);
	const view = await viewFor(event.locals.db, event.locals.viewer, contest, access);
	if (!view) error(403, "You don't have access to this board.");
	return json(
		{ socket: await liveTicket(env, contest.id, view) },
		{ headers: { 'cache-control': 'private, no-store' } }
	);
};
