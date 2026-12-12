/**
 * JudgeSlot: owns one judge container (PLAN.md sections 3 and 4.1). Named "<room>-<lane>-<n>",
 * so slots only ever exist under names the room chooses, and the room only uses indexes below
 * the contest's pool size.
 *
 * When woken it takes a seat from JudgeFleet, starts its container if needed, and keeps asking
 * its room for jobs until there are none. Then it stops the container after IDLE_MS, unless the
 * contest is running and the room wants judges kept warm. The container also has an inactivity
 * timeout as a backstop, so it stops even if this object never runs again.
 */
import { DurableObject } from 'cloudflare:workers';
import { getDb } from '../db/index.ts';
import { blobKey } from '../blobs.ts';
import type { JudgeEvent, JudgeResponse, RunResponse } from '../judging/protocol.ts';
import { testShares, type JudgeProgress } from '../../progress.ts';
import { runCapMs } from '../judging/runs.ts';
import { buildRequest, judgingError, type Handout } from '../judging/results.ts';
import { parseSlotName } from '../judging/rules.ts';
import { fleetStub, roomStub } from '../judging/stubs.ts';

const PORT = 8080;
const MINUTE = 60_000;
/** Stop an idle container after this long. */
const IDLE_MS = 5 * MINUTE;
/** The container's own backstop, in case this object never wakes to stop it. */
const INACTIVITY_MS = 10 * MINUTE;
/** Cold starts took 0.5 to 6.6 s in the spike. */
const START_TIMEOUT_MS = 60_000;
/** After a custom-sized container fails to start, use standard-2 for this long. */
const FALLBACK_MS = 60 * MINUTE;
/** 1 vCPU, 3 GiB and 6 GB (PLAN.md section 4.1). The sandbox cgroup is capped at 2560 MB. */
const CUSTOM_INSTANCE = { vcpu: 1, memoryMib: 3072, diskMb: 6000 };

/** Compiling and uploading on top of the run time limits. */
const JOB_OVERHEAD_MS = 2 * MINUTE;
/** Progress goes to the room at most this often. Tests that end in between go as one step. */
const PROGRESS_MS = 250;

export class JudgeSlot extends DurableObject<Env> {
	private loop: Promise<void> | null = null;
	private starting: Promise<boolean> | null = null;
	private name = '';
	/** Set while an admin or the site cap stops this judge, so the job doesn't count as failed. */
	private stopping = false;

	private get container(): Container {
		const c = this.ctx.container;
		if (!c) throw new Error('This Durable Object has no container.');
		return c;
	}

	/**
	 * Set only by `pnpm dev` (scripts/dev-config.js): the judge image runs in local Docker, outside
	 * this object, so there's no container to start or stop here.
	 */
	private get devAgent(): string | null {
		return (this.env as unknown as { JUDGE_AGENT_URL?: string }).JUDGE_AGENT_URL || null;
	}
	private devUp = false;

	private get running() {
		return this.devAgent ? this.devUp : this.container.running;
	}

	private agent(path: string, init?: RequestInit) {
		const dev = this.devAgent;
		if (dev) return fetch(`${dev}${path}`, init);
		return this.container.getTcpPort(PORT).fetch(`http://judge${path}`, init);
	}

	/** Starts pulling work, or only starts the container when `warm` is set. */
	async wake(name: string, warm = false): Promise<void> {
		if (!parseSlotName(name)) throw new Error(`Bad slot name ${name}`);
		if (this.name !== name) {
			this.name = name;
			this.ctx.storage.kv.put('name', name);
		}
		if (warm) {
			if (await this.ensureContainer(false)) await this.setIdleAlarm();
			// Warm slots still pull any work waiting.
		}
		this.loop ??= this.run().finally(() => (this.loop = null));
		this.ctx.waitUntil(this.loop);
	}

	private async run() {
		const { room } = parseSlotName(this.name)!;
		const rooms = roomStub(this.env, room);
		for (;;) {
			const h = await rooms.next(room, this.name);
			if (!h) break;
			if (!(await this.ensureContainer(true))) {
				// The fleet is full or the container won't start. Let another slot try.
				await rooms.giveBack(room, h, true);
				break;
			}
			if (h.run) {
				const result = await this.runOnce(room, h);
				if (result) await rooms.finishRun(room, h, result);
			} else {
				const result = await this.judge(room, h);
				if (result) await rooms.finish(room, h, result);
			}
			this.ctx.storage.kv.put('lastWork', Date.now());
		}
		// Waiting work in another lane may take this seat now.
		if (this.running) await fleetStub(this.env).idle(this.name);
		await this.setIdleAlarm();
	}

	/** The fleet gave this slot's seat to a slot with work. Stop, unless work arrived meanwhile. */
	async evicted(name: string): Promise<void> {
		this.name ||= name;
		if (this.loop) return;
		await this.stopContainer('gave its seat to waiting work');
	}

	/**
	 * An admin stopped this judge, or the site cap went down. A job in progress fails and goes
	 * back on the queue. If more work waits, the slot may start again.
	 */
	async stop(name: string, reason: string): Promise<void> {
		this.name ||= name;
		this.stopping = true;
		try {
			await this.stopContainer(reason);
			// Let a job in progress see its connection drop before clearing the flag.
			await scheduler.wait(1000);
		} finally {
			this.stopping = false;
		}
	}

	/** Judges one job. Null means the container failed, so the job went back to the queue. */
	private async judge(room: string, h: Handout): Promise<JudgeResponse | null> {
		const built = await buildRequest(getDb(this.env.DB), h);
		if ('error' in built) return judgingError(built.error);
		const req = built.request;
		const runMs =
			req.limits.timeMode === 'total' ? req.limits.timeMs : req.limits.timeMs * req.tests.length;
		const progress = this.progressReporter(room, h, built.inputSizes, built.teamId);
		const res = await this.exchange<JudgeResponse>(
			room,
			h,
			{ files: built.files },
			'/judge',
			req,
			3 * runMs + JOB_OVERHEAD_MS,
			progress.onEvent
		);
		await progress.close();
		if (res === 'lost' || res === 'failed') return null;
		if (res === 'too long') return judgingError('Judging took longer than the total time cap.');
		if (res instanceof MissingFile) return judgingError(res.message);
		if (res.missing?.length) return judgingError('The judge kept losing test files.');
		return res;
	}

	/**
	 * Turns the agent's events into progress for the room's live views. Rejudges show no progress,
	 * since nobody is watching them run. Sends at most every PROGRESS_MS, in order, and a failure
	 * to send never stops judging. Rejudges still get an `onEvent`, because the agent always streams
	 * POST /judge, and without one the slot would read the stream as a single JSON body.
	 */
	private progressReporter(room: string, h: Handout, inputSizes: number[], teamId: string | null) {
		if (h.rejudgeId) return { onEvent: () => {}, close: async () => {} };
		const rooms = roomStub(this.env, room);
		const shares = testShares(inputSizes);
		const p: JudgeProgress = { phase: 'compiling', steps: [], next: 0 };
		let done = 0;
		let stepStart = Date.now();
		let pendingTo: number | null = null;
		let timer: ReturnType<typeof setTimeout> | null = null;
		let chain = Promise.resolve();
		const send = () => {
			timer = null;
			if (pendingTo !== null) {
				const now = Date.now();
				p.steps.push({ to: pendingTo, ms: now - stepStart });
				stepStart = now;
				pendingTo = null;
			}
			const copy = structuredClone(p);
			chain = chain.then(() =>
				rooms.progress(room, h, copy, teamId).then(
					() => {},
					(e: unknown) => console.warn('progress not sent', this.name, e)
				)
			);
		};
		const soon = () => (timer ??= setTimeout(send, PROGRESS_MS));
		const onEvent = (e: JudgeEvent) => {
			if (e.event === 'compiled') {
				p.phase = 'running';
				p.next = shares[0] ?? 1;
				stepStart = Date.now();
				soon();
			} else if (e.event === 'test') {
				done++;
				pendingTo = shares[done - 1] ?? 1;
				p.next = shares[done] ?? 1;
				if (done >= shares.length) p.phase = 'checking';
				soon();
			}
		};
		return {
			onEvent,
			close: async () => {
				if (timer) {
					clearTimeout(timer);
					send();
				}
				await chain;
			}
		};
	}

	/** Runs a sample run, custom input or test box query. Null means it went back to the queue. */
	private async runOnce(room: string, h: Handout): Promise<RunResponse | null> {
		const job = h.run!;
		const res = await this.exchange<RunResponse>(
			room,
			h,
			job,
			'/run',
			job.request,
			runCapMs(job.request)
		);
		const fail = (error: string): RunResponse => ({
			compile: { ok: true, output: '', timeMs: 0 },
			results: [],
			error
		});
		if (res === 'lost' || res === 'failed') return null;
		if (res === 'too long') return fail('The run took too long.');
		// The page gave up and deleted the source before the slot got to it.
		if (res instanceof MissingFile) return fail(res.message);
		if (res.missing?.length) return fail('The judge kept losing files.');
		return res;
	}

	/**
	 * Sends a job to the agent: uploads the files it lacks, posts it, and keeps the lease alive
	 * meanwhile. "lost" means the room gave the job to another slot, "failed" that the container
	 * failed and the job went back to the queue, "too long" that it passed `capMs`. A MissingFile
	 * means R2 lacks a file the job needs, which is no fault of the container.
	 */
	private async exchange<T extends { missing?: string[] }>(
		room: string,
		h: Handout,
		files: Files,
		path: string,
		body: unknown,
		capMs: number,
		onEvent?: (e: JudgeEvent) => void
	): Promise<T | MissingFile | 'lost' | 'failed' | 'too long'> {
		const rooms = roomStub(this.env, room);
		const abort = new AbortController();
		// Keep the lease alive, and stop if the room gave the job to someone else.
		const renew = setInterval(async () => {
			try {
				if (!(await rooms.renew(room, h))) abort.abort('lease lost');
			} catch {
				// The room is restarting. The lease is long enough to try again next minute.
			}
		}, MINUTE);
		try {
			await this.upload(files.files, files.keys, abort.signal);
			let res = await this.post<T>(path, body, abort.signal, capMs, onEvent);
			if (res.missing?.length) {
				// The agent dropped files from its cache in between. Send them again, once.
				await this.upload(res.missing, files.keys, abort.signal);
				res = await this.post<T>(path, body, abort.signal, capMs, onEvent);
			}
			return res;
		} catch (e) {
			if (abort.signal.reason === 'lease lost') return 'lost';
			if (e instanceof MissingFile) return e;
			if ((e as { tooLong?: boolean }).tooLong) {
				await this.stopContainer('job took too long');
				return 'too long';
			}
			const stopped = this.stopping;
			if (!stopped) console.error('judge container failed', this.name, e);
			await this.stopContainer(stopped ? 'stopped' : 'judge failed');
			// A job cut off by a deliberate stop goes back without counting as a failed attempt.
			await rooms.giveBack(room, h, stopped);
			return 'failed';
		} finally {
			clearInterval(renew);
		}
	}

	/**
	 * Sends the agent whatever sources, test data and programs it doesn't have yet. Files live in
	 * R2 under their hash, unless `keys` names another key.
	 */
	private async upload(
		hashes: string[],
		keys: Record<string, string> | undefined,
		signal: AbortSignal
	) {
		const res = await this.agent('/files/missing', {
			method: 'POST',
			headers: { 'content-type': 'application/json' },
			body: JSON.stringify({ hashes }),
			signal
		});
		if (!res.ok) throw new Error(`files/missing: ${res.status}`);
		const { missing } = (await res.json()) as { missing: string[] };
		for (const hash of missing) {
			const o = await this.env.FILES.get(keys?.[hash] ?? blobKey(hash));
			if (!o) throw new MissingFile(hash);
			const put = await this.agent(`/files/${hash}`, {
				method: 'PUT',
				body: o.body,
				headers: { 'content-length': String(o.size) },
				signal
			});
			if (!put.ok) throw new Error(`files/${hash}: ${put.status} ${await put.text()}`);
		}
	}

	/**
	 * Posts a job, capped at `capMs` (PLAN.md section 4.1). With `onEvent`, the answer is a stream
	 * of events, one JSON object per line, ending with the result.
	 */
	private async post<T>(
		path: string,
		body: unknown,
		signal: AbortSignal,
		capMs: number,
		onEvent?: (e: JudgeEvent) => void
	): Promise<T> {
		const cap = AbortSignal.timeout(capMs);
		const both = AbortSignal.any([signal, cap]);
		try {
			const res = await this.agent(path, {
				method: 'POST',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify(body),
				signal: both
			});
			if (!res.ok) throw new Error(`${path}: ${res.status} ${await res.text()}`);
			if (!onEvent) return (await res.json()) as T;
			return (await readEvents(res, onEvent)) as T;
		} catch (e) {
			if (cap.aborted && !signal.aborted)
				throw Object.assign(new Error('too long'), { tooLong: true });
			throw e;
		}
	}

	/**
	 * Takes a fleet seat and starts the container. False if the fleet is full or it won't start.
	 * `work` means a job is in hand, which may take an idle slot's seat. Warming never does.
	 */
	private async ensureContainer(work: boolean): Promise<boolean> {
		if (this.running) {
			const fleet = fleetStub(this.env);
			if (await fleet.acquire(this.name, work)) return true;
			// The seat went to another slot and the fleet is full.
			await this.stopContainer('lost its seat');
			return false;
		}
		this.starting ??= this.start(work).finally(() => (this.starting = null));
		return this.starting;
	}

	private async start(work: boolean): Promise<boolean> {
		const fleet = fleetStub(this.env);
		if (!(await fleet.acquire(this.name, work))) {
			console.warn('judge fleet is full', this.name);
			return false;
		}
		let custom = false;
		if (!this.devAgent) {
			const c = this.container;
			const failedAt = this.ctx.storage.kv.get<number>('customFailedAt') ?? 0;
			custom =
				(this.env.JUDGE_INSTANCE as string) === 'custom' && Date.now() - failedAt > FALLBACK_MS;
			const instance = custom ? CUSTOM_INSTANCE : 'standard-2';
			try {
				c.start({ image: c.images.judge, instance, enableInternet: false });
			} catch (e) {
				console.error('judge container refused to start', this.name, instance, e);
				if (custom) this.ctx.storage.kv.put('customFailedAt', Date.now());
				await fleet.release(this.name);
				return false;
			}
			this.ctx.waitUntil(
				c
					.monitor()
					.catch((e: unknown) => console.error('judge container exited', this.name, e))
					.finally(() => fleet.release(this.name))
			);
			await c.setInactivityTimeout(INACTIVITY_MS);
		}
		this.ctx.storage.kv.put('lastWork', Date.now());
		const until = Date.now() + START_TIMEOUT_MS;
		while (Date.now() < until) {
			try {
				const r = await this.agent('/health', { signal: AbortSignal.timeout(1000) });
				await r.body?.cancel();
				if (r.ok) {
					this.devUp = true;
					const size = this.devAgent ? 'local Docker' : custom ? 'custom' : 'standard-2';
					await fleet.started(this.name, size);
					return true;
				}
			} catch {
				// Not listening yet.
			}
			await scheduler.wait(200);
		}
		console.error('judge container did not start', this.name, custom ? 'custom size' : '');
		// If Cloudflare won't run the custom size, the next start uses standard-2.
		if (custom) this.ctx.storage.kv.put('customFailedAt', Date.now());
		await this.stopContainer('did not start');
		return false;
	}

	private async stopContainer(reason: string) {
		this.devUp = false;
		try {
			if (!this.devAgent && this.container.running) await this.container.destroy(reason);
		} finally {
			await fleetStub(this.env).release(this.name);
		}
	}

	private async setIdleAlarm() {
		if ((await this.ctx.storage.getAlarm()) === null) {
			await this.ctx.storage.setAlarm(Date.now() + MINUTE);
		}
	}

	/** Every minute while the container runs: heartbeat, and stop it once idle long enough. */
	async alarm() {
		this.name ||= this.ctx.storage.kv.get<string>('name') ?? '';
		if (!this.name || !this.running) {
			if (this.name) await fleetStub(this.env).release(this.name);
			return;
		}
		if (this.loop) {
			await this.ctx.storage.setAlarm(Date.now() + MINUTE);
			return;
		}
		const { room } = parseSlotName(this.name)!;
		const warm = await roomStub(this.env, room)
			.keepWarm(room, this.name)
			.catch(() => false);
		const idleFor = Date.now() - (this.ctx.storage.kv.get<number>('lastWork') ?? 0);
		if (!warm && idleFor >= IDLE_MS) {
			await this.stopContainer('idle');
			return;
		}
		if (!(await fleetStub(this.env).heartbeat(this.name))) {
			await this.stopContainer('fleet full');
			return;
		}
		// Pick up anything that arrived while the room thought this slot was busy.
		this.loop ??= this.run().finally(() => (this.loop = null));
		this.ctx.waitUntil(this.loop);
		await this.ctx.storage.setAlarm(Date.now() + MINUTE);
	}
}

/** What a job reads: hashes, and R2 keys for any not stored under their hash. */
type Files = { files: string[]; keys?: Record<string, string> };

/** R2 has no file under a hash a job needs. */
class MissingFile extends Error {
	constructor(hash: string) {
		super(`A file the judge needs is missing from storage (${hash.slice(0, 12)}).`);
	}
}

/** Reads a judge stream, passing each event on, and returns the result from its last line. */
async function readEvents(res: Response, onEvent: (e: JudgeEvent) => void) {
	if (!res.body) throw new Error('The judge sent no body.');
	const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
	let buf = '';
	for (;;) {
		const { value, done } = await reader.read();
		if (value) buf += value;
		let nl: number;
		while ((nl = buf.indexOf('\n')) >= 0) {
			const line = buf.slice(0, nl).trim();
			buf = buf.slice(nl + 1);
			if (!line) continue;
			const e = JSON.parse(line) as JudgeEvent;
			if (e.event === 'done') return e.result;
			onEvent(e);
		}
		if (done) throw new Error('The judge stream ended without a result.');
	}
}
