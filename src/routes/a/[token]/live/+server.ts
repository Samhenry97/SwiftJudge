import { error, json } from '@sveltejs/kit';
import { env } from 'cloudflare:workers';
import { audienceView, liveTicket } from '#lib/server/live-views.ts';
import type { RequestHandler } from './$types';

/** A fresh socket address for an audience board, for reconnects. */
export const GET: RequestHandler = async (event) => {
	const found = await audienceView(event.locals.db, event.params.token);
	if (!found) error(404, 'This audience link no longer works.');
	return json(
		{ socket: await liveTicket(env, found.contest.id, found.view) },
		{ headers: { 'cache-control': 'no-store' } }
	);
};
