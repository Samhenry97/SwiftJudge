/**
 * The contest's job queue, held in memory by the ContestRoom Durable Object (PLAN.md section 3).
 * D1 is the record: the room rebuilds this from submissions and rejudge items when it wakes.
 * No I/O here, so the ordering and lease rules are easy to test.
 */
import type { Lane } from './rules.ts';

/** New official submissions first, then rejudges, then staff test runs. */
export const PRIORITY = { submission: 0, rejudge: 1, test: 2 } as const;

export type Job = {
	/** "s:<submission>", "r:<rejudge>:<submission>", "t:<test run>" or "x:<run>". */
	key: string;
	lane: Lane;
	priority: number;
	/** When it was queued, for first in, first out. */
	at: number;
	/** Empty for test runs and unrecorded runs. */
	submissionId: string;
	rejudgeId: string | null;
	/** A staff test run, which lives in the room's storage instead of D1. */
	testRunId?: string | null;
	/** Times a slot has taken it, counting the current lease. */
	attempts: number;
};

export type Lease = { token: string; slot: string; expiresAt: number };

export const jobKey = (submissionId: string, rejudgeId: string | null = null) =>
	rejudgeId ? `r:${rejudgeId}:${submissionId}` : `s:${submissionId}`;

export const testJobKey = (testRunId: string) => `t:${testRunId}`;

/** Unrecorded runs (runs.ts) live only in the room's memory, never in D1. */
export const runJobKey = (id: string) => `x:${id}`;
export const isRunJob = (key: string) => key.startsWith('x:');

const order = (a: Job, b: Job) =>
	a.priority - b.priority || a.at - b.at || (a.key < b.key ? -1 : a.key > b.key ? 1 : 0);

export class JobQueue {
	private jobs = new Map<string, Job>();
	private leases = new Map<string, Lease>();

	get size() {
		return this.jobs.size;
	}

	has(key: string) {
		return this.jobs.has(key);
	}

	get(key: string) {
		return this.jobs.get(key);
	}

	/** Adds a job, or leaves it alone if it's already queued. */
	add(job: Job, lease?: Lease) {
		if (this.jobs.has(job.key)) return;
		this.jobs.set(job.key, job);
		if (lease) this.leases.set(job.key, lease);
	}

	remove(key: string) {
		this.jobs.delete(key);
		this.leases.delete(key);
	}

	lease(key: string) {
		return this.leases.get(key);
	}

	/** Jobs in a lane nobody holds, in the order they should be judged. */
	available(lane: Lane, now: number): Job[] {
		return [...this.jobs.values()]
			.filter((j) => j.lane === lane && !this.isLeased(j.key, now))
			.sort(order);
	}

	private isLeased(key: string, now: number) {
		const l = this.leases.get(key);
		return !!l && l.expiresAt > now;
	}

	/** Hands the next job in a lane to a slot. */
	take(lane: Lane, slot: string, now: number, leaseMs: number, token: string) {
		const job = this.available(lane, now)[0];
		if (!job) return null;
		job.attempts += 1;
		this.leases.set(job.key, { token, slot, expiresAt: now + leaseMs });
		return job;
	}

	/** Keeps a lease alive. False if the job moved on, so the slot should stop. */
	renew(key: string, token: string, now: number, leaseMs: number): boolean {
		const l = this.leases.get(key);
		if (!l || l.token !== token || !this.jobs.has(key)) return false;
		l.expiresAt = now + leaseMs;
		return true;
	}

	/** Whether this token still holds the job. */
	holds(key: string, token: string): boolean {
		return this.leases.get(key)?.token === token && this.jobs.has(key);
	}

	/** Gives a job back so another slot can take it. */
	release(key: string, token: string, undoAttempt = false): boolean {
		if (!this.holds(key, token)) return false;
		this.leases.delete(key);
		const job = this.jobs.get(key);
		if (job && undoAttempt) job.attempts = Math.max(0, job.attempts - 1);
		return true;
	}

	/** Jobs whose lease ran out, with their leases cleared. */
	expire(now: number): Job[] {
		const out: Job[] = [];
		for (const [key, l] of this.leases) {
			if (l.expiresAt <= now) {
				this.leases.delete(key);
				const job = this.jobs.get(key);
				if (job) out.push(job);
			}
		}
		return out;
	}

	/** The soonest lease expiry, for scheduling the next check. */
	nextExpiry(): number | null {
		let min: number | null = null;
		for (const l of this.leases.values()) if (min === null || l.expiresAt < min) min = l.expiresAt;
		return min;
	}

	counts(now: number) {
		let queued = 0;
		let judging = 0;
		for (const j of this.jobs.values()) {
			if (this.isLeased(j.key, now)) judging++;
			else queued++;
		}
		return { queued, judging };
	}
}
