import { error } from '@sveltejs/kit';
import { env } from 'cloudflare:workers';
import { loadContest } from '#lib/server/auth.ts';
import { archivePrefix } from '#lib/server/exports.ts';
import type { RequestHandler } from './$types';

/** Downloads a saved contest archive. Contest admins only. */
export const GET: RequestHandler = async (event) => {
	const { contest } = await loadContest(event, event.params.slug, 'manage');
	const id = event.params.id;
	if (!/^[0-9A-Z]{26}$/.test(id)) error(404, 'No such archive.');
	const o = await env.FILES.get(`${archivePrefix(contest.id)}${id}.zip`);
	if (!o) error(404, 'No such archive.');
	return new Response(o.body, {
		headers: {
			'content-type': 'application/zip',
			'content-length': String(o.size),
			'content-disposition': `attachment; filename="${contest.slug}-archive-${id}.zip"`,
			'cache-control': 'private, no-store'
		}
	});
};
