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
import type { JudgeResponse, RunResponse } from '../judging/protocol.ts';
import { runCapMs } from '../judging/runs.ts';
import { buildRequest, judgingError, type Handout } from '../judging/results.ts';
import { parseSlotName } from '../judging/rules.ts';
import { fleetStub, maxJudges, roomStub } from '../judging/stubs.ts';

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

export class JudgeSlot extends DurableObject<Env> {
	private loop: Promise<void> | null = null;
	private starting: Promise<boolean> | null = null;
	private name = '';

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

	/** Judges one job. Null means the container failed, so the job went back to the queue. */
	private async judge(room: string, h: Handout): Promise<JudgeResponse | null> {
		const db = getDb(this.env.DB);
		const built = await buildRequest(db, h, async (hash) => {
			const o = await this.env.FILES.get(blobKey(hash));
			return o ? o.text() : null;
		});
		if ('error' in built) return judgingError(built.error);
		const req = built.request;
		const runMs =
			req.limits.timeMode === 'total' ? req.limits.timeMs : req.limits.timeMs * req.tests.length;
		const res = await this.exchange<JudgeResponse>(
			room,
			h,
			built.files,
			'/judge',
			req,
			3 * runMs + JOB_OVERHEAD_MS
		);
		if (res === 'lost' || res === 'failed') return null;
		if (res === 'too long') return judgingError('Judging took longer than the total time cap.');
		if (res.missing?.length) return judgingError('The judge kept losing test files.');
		return res;
	}

	/** Runs a sample run, custom input or test box query. Null means it went back to the queue. */
	private async runOnce(room: string, h: Handout): Promise<RunResponse | null> {
		const job = h.run!;
		const res = await this.exchange<RunResponse>(
			room,
			h,
			job.files,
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
		if (res.missing?.length) return fail('The judge kept losing files.');
		return res;
	}

	/**
	 * Sends a job to the agent: uploads the files it lacks, posts it, and keeps the lease alive
	 * meanwhile. "lost" means the room gave the job to another slot, "failed" that the container
	 * failed and the job went back to the queue, "too long" that it passed `capMs`.
	 */
	private async exchange<T extends { missing?: string[] }>(
		room: string,
		h: Handout,
		files: string[],
		path: string,
		body: unknown,
		capMs: number
	): Promise<T | 'lost' | 'failed' | 'too long'> {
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
			await this.upload(files, abort.signal);
			let res = await this.post<T>(path, body, abort.signal, capMs);
			if (res.missing?.length) {
				// The agent dropped files from its cache in between. Send them again, once.
				await this.upload(res.missing, abort.signal);
				res = await this.post<T>(path, body, abort.signal, capMs);
			}
			return res;
		} catch (e) {
			if (abort.signal.reason === 'lease lost') return 'lost';
			if ((e as { tooLong?: boolean }).tooLong) {
				await this.stopContainer('job took too long');
				return 'too long';
			}
			console.error('judge container failed', this.name, e);
			await this.stopContainer('judge failed');
			await rooms.giveBack(room, h);
			return 'failed';
		} finally {
			clearInterval(renew);
		}
	}

	/** Sends the agent whatever test data and programs it doesn't have yet. */
	private async upload(hashes: string[], signal: AbortSignal) {
		const res = await this.agent('/files/missing', {
			method: 'POST',
			headers: { 'content-type': 'application/json' },
			body: JSON.stringify({ hashes }),
			signal
		});
		if (!res.ok) throw new Error(`files/missing: ${res.status}`);
		const { missing } = (await res.json()) as { missing: string[] };
		for (const hash of missing) {
			const o = await this.env.FILES.get(blobKey(hash));
			if (!o) throw new Error(`Blob ${hash} is missing from R2`);
			const put = await this.agent(`/files/${hash}`, {
				method: 'PUT',
				body: o.body,
				headers: { 'content-length': String(o.size) },
				signal
			});
			if (!put.ok) throw new Error(`files/${hash}: ${put.status} ${await put.text()}`);
		}
	}

	/** Posts a job, capped at `capMs` (PLAN.md section 4.1). */
	private async post<T>(
		path: string,
		body: unknown,
		signal: AbortSignal,
		capMs: number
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
			return (await res.json()) as T;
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
			if (await fleet.acquire(this.name, maxJudges(this.env), work)) return true;
			// The seat went to another slot and the fleet is full.
			await this.stopContainer('lost its seat');
			return false;
		}
		this.starting ??= this.start(work).finally(() => (this.starting = null));
		return this.starting;
	}

	private async start(work: boolean): Promise<boolean> {
		const fleet = fleetStub(this.env);
		if (!(await fleet.acquire(this.name, maxJudges(this.env), work))) {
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
		if (!(await fleetStub(this.env).heartbeat(this.name, maxJudges(this.env)))) {
			await this.stopContainer('fleet full');
			return;
		}
		// Pick up anything that arrived while the room thought this slot was busy.
		this.loop ??= this.run().finally(() => (this.loop = null));
		this.ctx.waitUntil(this.loop);
		await this.ctx.storage.setAlarm(Date.now() + MINUTE);
	}
}
