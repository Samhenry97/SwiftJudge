import { error } from '@sveltejs/kit';
import { env } from 'cloudflare:workers';
import { loadContest } from '#lib/server/auth.ts';
import { problemsetHtml, problemsetParts } from '#lib/server/problemset.ts';
import type { RequestHandler } from './$types';

/** The problemset page the PDF prints, to check before locking. */
export const GET: RequestHandler = async (event) => {
	const { contest } = await loadContest(event, event.params.slug, 'manage');
	const db = event.locals.db;
	const divisionId = event.url.searchParams.get('division') || null;
	const part = (await problemsetParts(db, contest.id)).find((p) => p.divisionId === divisionId);
	if (!part) error(404, 'No such division.');
	const grey = event.url.searchParams.has('grey');
	return new Response(await problemsetHtml(db, env.FILES, contest, part, { grey }), {
		headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'private, no-store' }
	});
};
