/**
 * Containers spike. One Durable Object per allowed instance size, each owning one container
 * that runs the judge agent (container/agent.py) with isolate inside.
 *
 * Cost guards:
 * - Only the sizes in SIZES get a Durable Object, so at most that many containers can exist.
 * - Every request needs the SPIKE_TOKEN secret.
 * - SPIKE_ENABLED = "false" refuses everything.
 * - Containers stop 2 minutes after the last request, and `stop` destroys one at once.
 */
import { DurableObject } from 'cloudflare:workers';

interface Env {
	SLOT: DurableObjectNamespace<JudgeSlot>;
	SPIKE_TOKEN: string;
	SPIKE_ENABLED: string;
}

const SIZES = ['standard-1', 'standard-2'] as const;
type Size = (typeof SIZES)[number];

const PORT = 8080;
const IDLE_MS = 2 * 60 * 1000;

// The container API is newer than the types this spike was written against.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Container = any;

export class JudgeSlot extends DurableObject<Env> {
	private starting?: Promise<number>;

	private get container(): Container {
		return (this.ctx as unknown as { container: Container }).container;
	}

	async fetch(request: Request): Promise<Response> {
		const url = new URL(request.url);
		const size = request.headers.get('x-size') as Size;
		const c = this.container;

		if (url.pathname === '/stop') {
			if (c.running) await c.destroy('spike stop');
			return Response.json({ stopped: true });
		}
		if (url.pathname === '/status') {
			return Response.json({ running: c.running });
		}

		// Start if needed and report how long the cold start took.
		let coldStartMs = 0;
		if (!c.running || this.starting) {
			this.starting ??= this.start(size).finally(() => (this.starting = undefined));
			coldStartMs = await this.starting;
		}
		await c.setInactivityTimeout(IDLE_MS);

		if (url.pathname === '/start') {
			return Response.json({ started: true, coldStartMs });
		}

		const forwarded = new Request(`http://container${url.pathname}${url.search}`, request);
		forwarded.headers.delete('host');
		const res: Response = await c.getTcpPort(PORT).fetch(forwarded);
		const out = new Response(res.body, res);
		out.headers.set('x-cold-start-ms', String(coldStartMs));
		return out;
	}

	private async start(size: Size): Promise<number> {
		const c = this.container;
		const began = Date.now();
		if (!c.running) {
			c.start({ image: c.images.base, instance: size, enableInternet: false });
		}
		this.ctx.waitUntil(
			c.monitor().catch((e: { exitCode?: number }) => console.error('container exited', e))
		);
		for (let i = 0; i < 300; i++) {
			try {
				const r: Response = await c
					.getTcpPort(PORT)
					.fetch('http://container/health', { signal: AbortSignal.timeout(1000) });
				await r.body?.cancel();
				if (r.ok) return Date.now() - began;
			} catch {
				// Not listening yet.
			}
			await scheduler.wait(200);
		}
		throw new Error('Container did not answer on port 8080 within 60 seconds');
	}
}

function safeEqual(a: string, b: string): boolean {
	if (a.length !== b.length) return false;
	let diff = 0;
	for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
	return diff === 0;
}

export default {
	async fetch(request: Request, env: Env): Promise<Response> {
		if (env.SPIKE_ENABLED !== 'true') return new Response('Spike is switched off.', { status: 503 });

		const token = request.headers.get('authorization')?.replace(/^Bearer /, '') ?? '';
		if (!env.SPIKE_TOKEN || !safeEqual(token, env.SPIKE_TOKEN)) {
			return new Response('Not found', { status: 404 });
		}

		// /<size>/<path>, for example /standard-2/probe
		const url = new URL(request.url);
		const [, size, ...rest] = url.pathname.split('/');
		if (!SIZES.includes(size as Size)) {
			return new Response(`Size must be one of ${SIZES.join(', ')}`, { status: 400 });
		}

		const stub = env.SLOT.getByName(`slot-${size}`);
		const inner = new Request(`https://slot/${rest.join('/')}${url.search}`, request);
		inner.headers.set('x-size', size);
		return stub.fetch(inner);
	}
} satisfies ExportedHandler<Env>;
