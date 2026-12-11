/**
 * The Durable Objects on their own, for `pnpm dev` (scripts/dev.mjs). `vite dev` can't host
 * Durable Objects, so `wrangler dev` runs this Worker next to it, and the dev server's bindings
 * point here (vite.config.ts). Production serves them from the SvelteKit Worker instead.
 */
export * from './index.ts';

export default {
	fetch: () => new Response('SwiftJudge Durable Objects for pnpm dev.', { status: 404 })
};
