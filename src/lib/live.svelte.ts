/**
 * The browser side of the live board (PLAN.md sections 9 and 10). Holds the latest message,
 * keeps the socket open, and ticks a clock corrected for the gap between this device's time and
 * the server's.
 */
import type { FeedSubmission, LiveMessage, SubmissionMessage } from './board.ts';
import { clockState, type ClockState } from './clock.ts';
import type { JudgeProgress, ProgressMessage } from './progress.ts';

const PING_MS = 30_000;
/** A socket that doesn't answer a ping this fast after the tab comes back is treated as dead. */
const STALE_MS = 4000;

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
export class LiveBoard<
	M extends { clock: ClockState; team?: { submissions: FeedSubmission[] } } = LiveMessage
> {
	message = $state<M | null>(null);
	/** Live judging progress for the team's own submissions, by submission ID. */
	progress = $state<Record<string, JudgeProgress>>({});
	connected = $state(false);
	ticker = new Ticker();
	#socket: WebSocket | null = null;
	#retry = 0;
	#stopped = false;
	#timer: ReturnType<typeof setTimeout> | undefined;
	#lastHeard = 0;

	constructor(
		initial: M | null,
		private first: string,
		private ticketUrl: string
	) {
		this.message = initial;
		if (initial) this.ticker.sync(initial.clock.now);
	}

	/**
	 * Connects and keeps reconnecting until the cleanup runs. Background tabs run timers late
	 * (Chrome about once a minute after five hidden minutes), so the backoff alone could leave a
	 * dropped socket down for a minute. Coming back to the tab, or the network coming back,
	 * reconnects at once, and checks an open socket still answers, since one can die quietly while
	 * a laptop sleeps.
	 */
	start() {
		this.#stopped = false;
		const stopTick = this.ticker.start();
		this.#open(this.first);
		const ping = setInterval(() => {
			if (this.#socket?.readyState === WebSocket.OPEN) this.#socket.send('ping');
		}, PING_MS);
		const wake = () => {
			if (document.visibilityState === 'visible') this.#check();
		};
		const online = () => this.#check();
		document.addEventListener('visibilitychange', wake);
		addEventListener('focus', wake);
		addEventListener('online', online);
		return () => {
			this.#stopped = true;
			clearInterval(ping);
			clearTimeout(this.#timer);
			stopTick();
			document.removeEventListener('visibilitychange', wake);
			removeEventListener('focus', wake);
			removeEventListener('online', online);
			this.#socket?.close(1000);
		};
	}

	/** Reconnects now if the socket is down, or pings it and gives up on it if it stays quiet. */
	#check() {
		if (this.#stopped) return;
		const ws = this.#socket;
		if (!ws || ws.readyState === WebSocket.CLOSED || ws.readyState === WebSocket.CLOSING) {
			clearTimeout(this.#timer);
			this.#retry = 0;
			this.#reconnect();
			return;
		}
		if (ws.readyState !== WebSocket.OPEN) return;
		const asked = Date.now();
		ws.send('ping');
		setTimeout(() => {
			if (this.#socket === ws && this.#lastHeard < asked) {
				// Its close event may never come. Start over without waiting for it.
				this.#socket = null;
				this.connected = false;
				ws.close();
				this.#check();
			}
		}, STALE_MS);
	}

	/** One submission, judged just now, ahead of the full feed. */
	#patch(s: FeedSubmission) {
		const prev = this.progress;
		if (s.state === 'done' && prev[s.id]) {
			const rest = { ...prev };
			delete rest[s.id];
			this.progress = rest;
		}
		const msg = this.message;
		if (!msg?.team) return;
		const list = msg.team.submissions;
		const i = list.findIndex((x) => x.id === s.id);
		const submissions = i < 0 ? [s, ...list] : list.map((x, j) => (j === i ? s : x));
		this.message = { ...msg, team: { ...msg.team, submissions } };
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
			this.#lastHeard = Date.now();
			if (e.data === 'pong') return;
			const raw = JSON.parse(e.data as string) as { type?: string };
			if (raw.type === 'submission') {
				this.#patch((raw as SubmissionMessage).submission);
				return;
			}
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
			// A socket given up on closes late. It mustn't mark its replacement down.
			if (this.#socket !== ws) return;
			this.connected = false;
			if (this.#stopped) return;
			const wait = Math.min(30_000, 1000 * 2 ** this.#retry++) * (0.5 + Math.random());
			clearTimeout(this.#timer);
			this.#timer = setTimeout(() => this.#reconnect(), wait);
		};
	}

	#reconnecting = false;

	async #reconnect() {
		if (this.#stopped || this.#reconnecting) return;
		this.#reconnecting = true;
		try {
			const r = await fetch(this.ticketUrl, { headers: { accept: 'application/json' } });
			if (!r.ok) throw new Error(String(r.status));
			const { socket } = (await r.json()) as { socket: string };
			if (!this.#stopped) this.#open(socket);
		} catch {
			const wait = Math.min(30_000, 1000 * 2 ** this.#retry++);
			clearTimeout(this.#timer);
			this.#timer = setTimeout(() => this.#reconnect(), wait);
		} finally {
			this.#reconnecting = false;
		}
	}
}
