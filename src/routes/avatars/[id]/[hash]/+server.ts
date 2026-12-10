import { env } from 'cloudflare:workers';
import { error } from '@sveltejs/kit';
import type { RequestHandler } from './$types';

/** Profile pictures. The key changes whenever the picture does, so each one caches forever. */
export const GET: RequestHandler = async ({ params }) => {
	if (!/^[0-9A-Z]{26}$/.test(params.id) || !/^[0-9a-f]{16}$/.test(params.hash)) error(404);
	const object = await env.FILES.get(`avatars/${params.id}/${params.hash}`);
	if (!object) error(404);
	return new Response(object.body, {
		headers: {
			'content-type': object.httpMetadata?.contentType ?? 'application/octet-stream',
			'cache-control': 'public, max-age=31536000, immutable'
		}
	});
};
