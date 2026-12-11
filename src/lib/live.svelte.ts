/**
 * The browser side of the live board (PLAN.md sections 9 and 10). Holds the latest message,
 * keeps the socket open, and ticks a clock corrected for the gap between this device's time and
 * the server's.
 */
import type { LiveMessage } from './board.ts';
import { clockState, type ClockState } from './clock.ts';
import type { JudgeProgress, ProgressMessage } from './progress.ts';

const PING_MS = 30_000;

/** Ticks once a second while mounted. Pass the server's `now` to correct this device's clock. */
export class Ticker {
	now = $state(Date.now());
	offset = 0;

	/** Starts ticking. Returns the cleanup for `$effect` or `onMount`. */
	start() {
		const t = setInterval(() => (this.now = Date.now()), 1000);
		return () => clearInterval(t);
	}

	sync(serverNow: number) {
		this.offset = serverNow - Date.now();
	}

	/** The clock as of now, on the server's time. */
	clock(c: ClockState): ClockState {
		return clockState(c, this.now + this.offset);
	}
}

/**
 * A board or feed message kept up to date over the socket. `ticketUrl` returns a fresh socket
 * address for reconnects, since each ticket works once.
 */
export class LiveBoard<M extends { clock: ClockState } = LiveMessage> {
	message = $state<M | null>(null);
	/** Live judging progress for the team's own submissions, by submission ID. */
	progress = $state<Record<string, JudgeProgress>>({});
	connected = $state(false);
	ticker = new Ticker();
	#socket: WebSocket | null = null;
	#retry = 0;
	#stopped = false;

	constructor(
		initial: M | null,
		private first: string,
		private ticketUrl: string
	) {
		this.message = initial;
		if (initial) this.ticker.sync(initial.clock.now);
	}

	/** Connects and keeps reconnecting until the cleanup runs. */
	start() {
		this.#stopped = false;
		const stopTick = this.ticker.start();
		this.#open(this.first);
		const ping = setInterval(() => {
			if (this.#socket?.readyState === WebSocket.OPEN) this.#socket.send('ping');
		}, PING_MS);
		return () => {
			this.#stopped = true;
			clearInterval(ping);
			stopTick();
			this.#socket?.close(1000);
		};
	}

	#open(path: string) {
		const url = new URL(path, location.href);
		url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:';
		const ws = new WebSocket(url);
		this.#socket = ws;
		ws.onopen = () => {
			this.connected = true;
			this.#retry = 0;
		};
		ws.onmessage = (e) => {
			if (e.data === 'pong') return;
			const raw = JSON.parse(e.data as string) as { type?: string };
			if (raw.type === 'progress') {
				const p = raw as ProgressMessage;
				const rest = { ...this.progress };
				delete rest[p.id];
				this.progress = p.progress ? { ...rest, [p.id]: p.progress } : rest;
				return;
			}
			const msg = raw as M;
			this.ticker.sync(msg.clock.now);
			this.message = msg;
		};
		ws.onclose = () => {
			this.connected = false;
			if (this.#stopped || this.#socket !== ws) return;
			const wait = Math.min(30_000, 1000 * 2 ** this.#retry++) * (0.5 + Math.random());
			setTimeout(() => this.#reconnect(), wait);
		};
	}

	async #reconnect() {
		if (this.#stopped) return;
		try {
			const r = await fetch(this.ticketUrl, { headers: { accept: 'application/json' } });
			if (!r.ok) throw new Error(String(r.status));
			const { socket } = (await r.json()) as { socket: string };
			this.#open(socket);
		} catch {
			const wait = Math.min(30_000, 1000 * 2 ** this.#retry++);
			setTimeout(() => this.#reconnect(), wait);
		}
	}
}
