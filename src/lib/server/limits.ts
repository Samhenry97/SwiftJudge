/** Workers rate limit bindings (wrangler.jsonc). Fails open if a binding is missing or errors. */
import type { RequestEvent } from '@sveltejs/kit';

export async function allowed(limit: RateLimit | undefined, key: string): Promise<boolean> {
	if (!limit) return true;
	try {
		return (await limit.limit({ key })).success;
	} catch {
		return true;
	}
}

export const clientIp = (event: RequestEvent) =>
	event.request.headers.get('cf-connecting-ip') ?? event.getClientAddress();
