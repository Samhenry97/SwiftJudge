/**
 * ContestRoom: one per contest, plus one named "practice" (PLAN.md section 3).
 *
 * It holds the job queue and the leases in memory and hands jobs to JudgeSlots, which pull work.
 * D1 is the record: when the room wakes it rebuilds the queue from submissions and rejudge items,
 * so a restart loses nothing. One request runs at a time in a Durable Object, so two slots can
 * never take the same job.
 *
 * Live updates to browsers (the board, verdicts) join this room in steps 5 and 6.
 */
import { DurableObject } from 'cloudflare:workers';
import { eq } from 'drizzle-orm';
import { getDb } from '../db/index.ts';
import { contests } from '../db/schema.ts';
import { randomToken } from '../ids.ts';
import { resolveSettings, SYSTEM_DEFAULTS } from '../../settings.ts';
import type { JudgeResponse } from '../judging/protocol.ts';
import { JobQueue, type Job } from '../judging/queue.ts';
import {
	finishRejudgeItem,
	finishSubmission,
	judgingError,
	loadQueue,
	markQueued,
	markTaken,
	type Handout
} from '../judging/results.ts';
import {
	LEASE_MS,
	MAX_ATTEMPTS,
	PRACTICE_ROOM,
	parseSlotName,
	poolsFor,
	shouldWarm,
	slotName,
	type Lane,
	type Pools
} from '../judging/rules.ts';
import { slotStub } from '../judging/stubs.ts';

const MINUTE = 60_000;

type ContestTimes = { startsAt: number | null; durationMs: number | null; state: string };

export class ContestRoom extends DurableObject<Env> {
	private queue = new JobQueue();
	private loading: Promise<void> | null = null;
	private room = '';
	private pools: Pools = { judge: 0, box: 0 };
	private contest: ContestTimes | null = null;
	/** Slots that are pulling work now. A slot leaves when it asks and gets nothing. */
	private active = new Set<string>();

	private get db() {
		return getDb(this.env.DB);
	}

	/** Loads the queue from D1 the first time, and the contest's pool sizes every time. */
	private async ready(room: string) {
		if (!/^[A-Za-z0-9]+$/.test(room)) throw new Error(`Bad room name ${room}`);
		if (this.room && this.room !== room) throw new Error('A room serves one contest.');
		if (!this.room) await this.ctx.storage.put('room', room);
		this.room = room;
		await this.refreshContest();
		this.loading ??= this.reload();
		await this.loading;
	}

	private async refreshContest() {
		if (this.room === PRACTICE_ROOM) {
			this.pools = poolsFor(null);
			return;
		}
		const [c] = await this.db
			.select({
				settings: contests.settings,
				startsAt: contests.startsAt,
				durationMs: contests.durationMs,
				state: contests.state
			})
			.from(contests)
			.where(eq(contests.id, this.room));
		if (!c) throw new Error(`No contest ${this.room}`);
		this.contest = c;
		this.pools =
			c.state === 'closed'
				? { judge: 0, box: 0 }
				: poolsFor(resolveSettings(SYSTEM_DEFAULTS, c.settings, null));
	}

	/** Adds anything in D1 the queue doesn't have yet. */
	private async reload() {
		for (const { job, lease } of await loadQueue(this.db, this.room)) this.queue.add(job, lease);
		await this.schedule();
	}

	// ---------------------------------------------------------------------------------------
	// Called by the app
	// ---------------------------------------------------------------------------------------

	/** A new submission or rejudge is in D1. Picks it up and wakes judges. */
	async poke(room: string): Promise<void> {
		await this.ready(room);
		this.loading = this.reload();
		await this.loading;
		await this.wake();
	}

	/** For the judge pages. */
	async status(room: string) {
		await this.ready(room);
		const now = Date.now();
		return { ...this.queue.counts(now), pools: this.pools, active: [...this.active].sort() };
	}

	// ---------------------------------------------------------------------------------------
	// Called by JudgeSlots
	// ---------------------------------------------------------------------------------------

	/** The next job for a slot, or null when there's nothing, which also marks the slot idle. */
	async next(room: string, slot: string): Promise<Handout | null> {
		await this.ready(room);
		const p = parseSlotName(slot);
		if (!p || p.room !== room) return null;
		// A slot past the current pool size (the admin shrank it) stops taking work.
		if (p.index >= this.pools[p.lane]) {
			this.active.delete(slot);
			return null;
		}
		await this.expire();
		const now = Date.now();
		for (;;) {
			const token = randomToken();
			const job = this.queue.take(p.lane, slot, now, LEASE_MS, token);
			if (!job) {
				this.active.delete(slot);
				return null;
			}
			this.active.add(slot);
			const h = handout(job, token);
			if (!(await markTaken(this.db, job, token, now + LEASE_MS))) {
				// Finished already, for example by a slot that kept judging through a restart.
				this.queue.remove(job.key);
				continue;
			}
			if (job.attempts > MAX_ATTEMPTS) {
				// It took down a judge every time. Don't let it loop.
				await this.record(
					h,
					judgingError(`Judges stopped while judging this ${job.attempts - 1} times.`)
				);
				continue;
			}
			await this.schedule();
			return h;
		}
	}

	/** Keeps a lease alive. False means stop: the job went to another slot. */
	async renew(room: string, h: Handout): Promise<boolean> {
		await this.ready(room);
		return this.queue.renew(h.key, h.token, Date.now(), LEASE_MS);
	}

	/** Records a result. False if the lease moved on, so the result is dropped. */
	async finish(room: string, h: Handout, r: JudgeResponse): Promise<boolean> {
		await this.ready(room);
		if (!this.queue.holds(h.key, h.token)) return false;
		return this.record(h, r);
	}

	/** A slot couldn't judge the job (its container died). Someone else gets it. */
	async giveBack(room: string, h: Handout, undoAttempt = false): Promise<void> {
		await this.ready(room);
		const job = this.queue.get(h.key);
		if (!job || !this.queue.release(h.key, h.token, undoAttempt)) return;
		await markQueued(this.db, job);
		await this.wake();
	}

	/** Whether a slot's container should stay up while idle: during a contest's warm window. */
	async keepWarm(room: string, slot: string): Promise<boolean> {
		await this.ready(room);
		const p = parseSlotName(slot);
		if (!p || p.index >= this.pools[p.lane] || !this.contest) return false;
		return this.contest.state !== 'closed' && shouldWarm(this.contest, Date.now());
	}

	// ---------------------------------------------------------------------------------------

	private async record(h: Handout, r: JudgeResponse): Promise<boolean> {
		const ok = h.rejudgeId
			? await finishRejudgeItem(this.db, this.env.FILES, h, r)
			: await finishSubmission(this.db, this.env.FILES, h, r);
		this.queue.remove(h.key);
		return ok;
	}

	/** Returns jobs whose slot went quiet to the queue. */
	private async expire() {
		const expired = this.queue.expire(Date.now());
		for (const job of expired) await markQueued(this.db, job);
		if (expired.length) await this.wake();
	}

	/** Wakes idle slots, one per waiting job, up to the pool size. */
	private async wake(warmAll = false) {
		const now = Date.now();
		for (const lane of ['judge', 'box'] as Lane[]) {
			let waiting = warmAll ? Infinity : this.queue.available(lane, now).length;
			for (let i = 0; i < this.pools[lane] && waiting > 0; i++) {
				const name = slotName(this.room, lane, i);
				if (this.active.has(name)) {
					waiting--;
					continue;
				}
				if (!warmAll) this.active.add(name);
				waiting--;
				this.ctx.waitUntil(
					slotStub(this.env, name)
						.wake(name, warmAll)
						.catch((e: unknown) => {
							this.active.delete(name);
							console.error('waking slot failed', name, e);
						})
				);
			}
		}
	}

	/** The next alarm: lease expiry, warming before a start, or a check each minute while warm. */
	private async schedule() {
		const now = Date.now();
		const times: number[] = [];
		const lease = this.queue.nextExpiry();
		if (lease !== null) times.push(lease + 1000);
		if (this.contest && this.contest.state !== 'closed' && this.contest.startsAt !== null) {
			if (shouldWarm(this.contest, now)) times.push(now + MINUTE);
			else if (this.contest.startsAt - 2 * MINUTE > now)
				times.push(this.contest.startsAt - 2 * MINUTE);
		}
		if (this.queue.size) times.push(now + 5 * MINUTE);
		if (!times.length) return;
		const at = Math.max(now + 1000, Math.min(...times));
		const current = await this.ctx.storage.getAlarm();
		if (current === null || current > at || current < now) await this.ctx.storage.setAlarm(at);
	}

	async alarm() {
		const room = (await this.ctx.storage.get<string>('room')) ?? this.room;
		if (!room) return;
		await this.ready(room);
		await this.expire();
		if (this.contest && this.contest.state !== 'closed' && shouldWarm(this.contest, Date.now())) {
			await this.wake(true);
		} else await this.wake();
		await this.schedule();
	}
}

const handout = (job: Job, token: string): Handout => ({
	key: job.key,
	token,
	submissionId: job.submissionId,
	rejudgeId: job.rejudgeId
});
