/** Serving stored text files, like test data and output, to the diff view and for download. */
import { error } from '@sveltejs/kit';
import { env } from 'cloudflare:workers';

/** How much the diff view loads at once. */
const CHUNK = 256 * 1024;

/**
 * An R2 object as plain text. Pass ?offset= to get the next piece for the diff view, or
 * ?download for the whole file as an attachment named `filename`.
 */
export async function textFileResponse(key: string | null, url: URL, filename: string) {
	if (!key) error(404, 'No file here.');
	const offset = Math.max(0, Number(url.searchParams.get('offset')) || 0);
	const whole = url.searchParams.has('download');
	const object = await env.FILES.get(key, whole ? undefined : { range: { offset, length: CHUNK } });
	if (!object) error(404, 'No file here.');
	return new Response(object.body, {
		headers: {
			'content-type': 'text/plain; charset=utf-8',
			'x-total-size': String(object.size),
			'cache-control': 'private, no-store',
			'x-content-type-options': 'nosniff',
			...(whole ? { 'content-disposition': `attachment; filename="${filename}"` } : {})
		}
	});
}
