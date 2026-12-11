/**
 * The Durable Objects on their own, for `pnpm dev` (scripts/dev.mjs). `vite dev` can't host
 * Durable Objects, so `wrangler dev` runs this Worker next to it, and the dev server's bindings
 * point here (vite.config.ts). It also takes the live board sockets, which the dev server proxies
 * here. Production serves both from the SvelteKit Worker instead.
 */
import { liveSocket } from '../live.ts';

export * from './index.ts';

export default {
	fetch: (request: Request, env: Env) =>
		liveSocket(request, env) ??
		new Response('SwiftJudge Durable Objects for pnpm dev.', { status: 404 })
};
