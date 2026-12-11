/**
 * ContestRoom: one per contest, plus one named "practice" (PLAN.md section 3).
 *
 * It holds the job queue and the leases in memory and hands jobs to JudgeSlots, which pull work.
 * D1 is the record: when the room wakes it rebuilds the queue from submissions and rejudge items,
 * so a restart loses nothing. One request runs at a time in a Durable Object, so two slots can
 * never take the same job.
 *
 * The practice room also runs staff test runs (testruns.ts). Those live only in this object's
 * storage and R2, never in D1, and are deleted after an hour.
 *
 * Live updates to browsers (the board, verdicts) join this room in steps 5 and 6.
 */
import { DurableObject } from 'cloudflare:workers';
import { eq } from 'drizzle-orm';
import { getDb } from '../db/index.ts';
import { contests } from '../db/schema.ts';
import { randomToken, ulid } from '../ids.ts';
import { resolveSettings, SYSTEM_DEFAULTS } from '../../settings.ts';
import type { JudgeResponse } from '../judging/protocol.ts';
import { JobQueue, testJobKey as testRunJobKey, type Job } from '../judging/queue.ts';
import {
	finishRejudgeItem,
	finishSubmission,
	judgingError,
	loadQueue,
	markQueued,
	markTaken,
	storeResult,
	type Handout
} from '../judging/results.ts';
import {
	isExpired,
	MAX_OPEN_TEST_RUNS,
	summarize,
	TEST_RUN_TTL_MS,
	testRunJob,
	testRunKey,
	trimForStorage,
	type TestRun,
	type TestRunSpec,
	type TestRunSummary
} from '../judging/testruns.ts';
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

	/** Adds anything in D1, and any unfinished test run, that the queue doesn't have yet. */
	private async reload() {
		for (const { job, lease } of await loadQueue(this.db, this.room)) this.queue.add(job, lease);
		if (this.room === PRACTICE_ROOM) {
			for (const run of await this.testRuns()) {
				if (run.state !== 'done' && !isExpired(run, Date.now())) this.queue.add(testRunJob(run));
			}
		}
		await this.schedule();
	}

	private async testRuns(): Promise<TestRun[]> {
		const map = await this.ctx.storage.list<TestRun>({ prefix: 'test:' });
		return [...map.values()];
	}

	private async getTestRun(id: string) {
		return (await this.ctx.storage.get<TestRun>(testRunKey(id))) ?? null;
	}

	private async putTestRun(run: TestRun) {
		await this.ctx.storage.put(testRunKey(run.id), run);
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

	/**
	 * Queues staff test runs. The caller checks the viewer may edit the problem. Returns the new
	 * ids, or an error when the problem already has too many runs waiting.
	 */
	async startTestRuns(
		room: string,
		specs: TestRunSpec[],
		by: string
	): Promise<{ ids: string[] } | { error: string }> {
		await this.ready(room);
		if (room !== PRACTICE_ROOM) return { error: 'Test runs use the practice room.' };
		const now = Date.now();
		const runs = await this.testRuns();
		const problemIds = new Set(specs.map((s) => s.problemId));
		const open = runs.filter(
			(r) => r.state !== 'done' && problemIds.has(r.problemId) && !isExpired(r, now)
		).length;
		if (open + specs.length > MAX_OPEN_TEST_RUNS) {
			return {
				error: `This problem already has ${open} test runs waiting. Try again when some finish.`
			};
		}
		const ids: string[] = [];
		for (const spec of specs) {
			const run: TestRun = {
				...spec,
				id: ulid(now),
				by,
				createdAt: now,
				state: 'queued',
				attempts: 0,
				finishedAt: null,
				result: null
			};
			await this.putTestRun(run);
			this.queue.add(testRunJob(run));
			ids.push(run.id);
		}
		await this.schedule();
		await this.wake();
		return { ids };
	}

	/** A problem's test runs from the last hour, newest first, without their source. */
	async listTestRuns(room: string, problemId: string): Promise<TestRunSummary[]> {
		await this.ready(room);
		const now = Date.now();
		return (await this.testRuns())
			.filter((r) => r.problemId === problemId && !isExpired(r, now))
			.sort((a, b) => b.createdAt - a.createdAt || (a.id < b.id ? 1 : -1))
			.map(summarize);
	}

	/** One test run with its source and result, if it belongs to this problem. */
	async testRun(room: string, problemId: string, id: string): Promise<TestRun | null> {
		await this.ready(room);
		const run = await this.getTestRun(id);
		return run && run.problemId === problemId && !isExpired(run, Date.now()) ? run : null;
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
			let h = handout(job, token);
			if (job.testRunId) {
				const run = await this.getTestRun(job.testRunId);
				if (!run || run.state === 'done') {
					this.queue.remove(job.key);
					continue;
				}
				await this.putTestRun({ ...run, state: 'judging', attempts: job.attempts });
				h = { ...h, test: testSpec(run) };
			} else if (!(await markTaken(this.db, job, token, now + LEASE_MS))) {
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
		await this.markQueued(job);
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
		const testRunId = this.queue.get(h.key)?.testRunId;
		const ok = testRunId
			? await this.finishTestRun(testRunId, h, r)
			: h.rejudgeId
				? await finishRejudgeItem(this.db, this.env.FILES, h, r)
				: await finishSubmission(this.db, this.env.FILES, h, r);
		this.queue.remove(h.key);
		return ok;
	}

	private async finishTestRun(id: string, h: Handout, r: JudgeResponse): Promise<boolean> {
		const run = await this.getTestRun(id);
		if (!run) return false;
		const stored = await storeResult(this.env.FILES, `testruns/${id}`, r);
		await this.putTestRun({
			...run,
			state: 'done',
			finishedAt: Date.now(),
			result: trimForStorage(stored)
		});
		return true;
	}

	/** Puts a job back in D1's queue, or marks a test run waiting again. */
	private async markQueued(job: Job) {
		if (!job.testRunId) return markQueued(this.db, job);
		const run = await this.getTestRun(job.testRunId);
		if (run && run.state !== 'done') await this.putTestRun({ ...run, state: 'queued' });
	}

	/** Returns jobs whose slot went quiet to the queue. */
	private async expire() {
		const expired = this.queue.expire(Date.now());
		for (const job of expired) await this.markQueued(job);
		if (expired.length) await this.wake();
	}

	/** Deletes test runs older than TEST_RUN_TTL_MS, with their output in R2. */
	private async cleanTestRuns() {
		if (this.room !== PRACTICE_ROOM) return;
		const now = Date.now();
		for (const run of await this.testRuns()) {
			if (!isExpired(run, now)) continue;
			this.queue.remove(testRunJobKey(run.id));
			const keys = run.result?.tests.flatMap((t) => (t.outputKey ? [t.outputKey] : [])) ?? [];
			if (keys.length) await this.env.FILES.delete(keys);
			await this.ctx.storage.delete(testRunKey(run.id));
		}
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
		if (this.room === PRACTICE_ROOM) {
			const oldest = Math.min(...(await this.testRuns()).map((r) => r.createdAt));
			if (Number.isFinite(oldest)) times.push(oldest + TEST_RUN_TTL_MS + 1000);
		}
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
		await this.cleanTestRuns();
		if (this.contest && this.contest.state !== 'closed' && shouldWarm(this.contest, Date.now())) {
			await this.wake(true);
		} else await this.wake();
		await this.schedule();
	}
}

const testSpec = (run: TestRun): TestRunSpec => ({
	problemId: run.problemId,
	version: run.version,
	languageId: run.languageId,
	source: run.source,
	label: run.label,
	solutionId: run.solutionId,
	expected: run.expected
});

const handout = (job: Job, token: string): Handout => ({
	key: job.key,
	token,
	submissionId: job.submissionId,
	rejudgeId: job.rejudgeId
});
