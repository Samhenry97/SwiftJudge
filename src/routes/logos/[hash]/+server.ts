import { env } from 'cloudflare:workers';
import { error } from '@sveltejs/kit';
import type { RequestHandler } from './$types';

/**
 * Sponsor logos. The key is the file's hash, so each one caches forever. SVGs can carry scripts,
 * so every logo goes out sandboxed: opened on its own, it can't run anything on our domain.
 */
export const GET: RequestHandler = async ({ params }) => {
	if (!/^[0-9a-f]{64}$/.test(params.hash)) error(404);
	const object = await env.FILES.get(`logos/${params.hash}`);
	if (!object) error(404);
	return new Response(object.body, {
		headers: {
			'content-type': object.httpMetadata?.contentType ?? 'application/octet-stream',
			'cache-control': 'public, max-age=31536000, immutable',
			'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'; sandbox",
			'x-content-type-options': 'nosniff'
		}
	});
};
