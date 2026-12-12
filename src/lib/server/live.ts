/**
 * Live board sockets (PLAN.md section 3). SvelteKit can't hand a WebSocket through, so this runs
 * in front of it: in production from the wrapper scripts/worker-exports.js writes, and in dev from
 * the Durable Object Worker, which vite.config.ts proxies `/live` to.
 *
 * It only checks that the room is a real contest, so a made-up address never creates a room. The
 * room itself only accepts a socket with a one-use ticket, which the app issues after checking the
 * session (src/routes/c/[slug]/live/+server.ts) or audience token.
 */
import { roomStub } from './judging/stubs.ts';

export function liveSocket(request: Request, env: Env): Promise<Response> | null {
	const m = /^\/live\/([A-Za-z0-9]{1,64})$/.exec(new URL(request.url).pathname);
	if (!m) return null;
	if (request.headers.get('upgrade') !== 'websocket') {
		return Promise.resolve(new Response('This address takes WebSockets.', { status: 426 }));
	}
	return toRoom(request, env, m[1]);
}

async function toRoom(request: Request, env: Env, room: string): Promise<Response> {
	const found = await env.DB.prepare('select 1 from contests where id = ?').bind(room).first();
	if (!found) return new Response('Not found.', { status: 404 });
	return roomStub(env, room).fetch(request);
}
