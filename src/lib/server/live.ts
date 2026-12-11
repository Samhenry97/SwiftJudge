/**
 * Live board sockets (PLAN.md section 3). SvelteKit can't hand a WebSocket through, so this runs
 * in front of it: in production from the wrapper scripts/worker-exports.js writes, and in dev from
 * the Durable Object Worker, which vite.config.ts proxies `/live` to.
 *
 * It checks nothing itself. The room only accepts a socket with a one-use ticket, which the app
 * issues after checking the session (src/routes/c/[slug]/live/+server.ts) or audience token.
 */
import { roomStub } from './judging/stubs.ts';

export function liveSocket(request: Request, env: Env): Promise<Response> | null {
	const m = /^\/live\/([A-Za-z0-9]+)$/.exec(new URL(request.url).pathname);
	if (!m) return null;
	if (request.headers.get('upgrade') !== 'websocket') {
		return Promise.resolve(new Response('This address takes WebSockets.', { status: 426 }));
	}
	return roomStub(env, m[1]).fetch(request);
}
