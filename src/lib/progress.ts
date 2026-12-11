/**
 * Live judging progress: what the judge reports while a submission runs, and how the result card
 * paces its bar. Safe to import in the browser.
 *
 * The bar never shows a count of tests. Each test takes a share of the bar by the size of its
 * input, so big tests take a big share, and the bar moves at the speed judging really goes, with
 * a floor so a fast run still reads as a run.
 */
import type { FailedAt } from './verdicts.ts';

export type ProgressPhase = 'compiling' | 'running' | 'checking';

export type JudgeProgress = {
	phase: ProgressPhase;
	/**
	 * Tests finished so far, in batches: where the bar ends after each batch (0 to 1) and how long
	 * the batch took to judge. Batches merge tests that finished close together, so they don't
	 * give away the number of tests.
	 */
	steps: { to: number; ms: number }[];
	/** Where the bar ends once the test running now finishes. */
	next: number;
};

/** A submission as its owner sees it, for the result card (src/lib/server/judging/status.ts). */
export type SubmissionStatus = {
	id: string;
	state: 'queued' | 'judging' | 'done';
	verdict: string | null;
	timeMs: number | null;
	memoryKb: number | null;
	failedAt: FailedAt;
	progress: JudgeProgress | null;
};

/** The socket message that carries a team's progress (PLAN.md section 8). */
export type ProgressMessage = { type: 'progress'; id: string; progress: JudgeProgress | null };

/** Every test gets at least this much weight, so tiny tests still move the bar. */
const MIN_WEIGHT = 4096;

/** Where the bar ends after each test, from the tests' input sizes in bytes. */
export function testShares(sizes: number[]): number[] {
	const weights = sizes.map((s) => Math.max(0, s) + MIN_WEIGHT);
	const total = weights.reduce((a, b) => a + b, 0);
	let sum = 0;
	return weights.map((w) => (sum += w) / total);
}

/** The whole bar takes at least this long, so a fast run still reads as a run. */
export const MIN_BAR_MS = 1800;
/** Never fall further behind the real judge than this. */
const MAX_LAG_MS = 2500;

/**
 * Turns progress into a bar position over time. Call `update` with each progress report and
 * `finish` once the verdict is in, then read `at(now)` every frame.
 */
export class BarPacer {
	/** Segments still to show: from, to, and how long to take. */
	#queue: { to: number; ms: number }[] = [];
	#from = 0;
	#start = 0;
	#seen = 0;
	#next = 0;
	#done = false;
	/** When the bar caught up with the judge, so it creeps from there. Null before any report. */
	#idleSince: number | null = null;
	/** The last position shown, so a new segment starts where the bar really is. */
	#shown = 0;

	/** Takes a progress report. Reports only ever add steps. */
	update(p: JudgeProgress, now: number) {
		this.#idleSince ??= now;
		for (const s of p.steps.slice(this.#seen)) this.#push(s.to, s.ms, now);
		this.#seen = Math.max(this.#seen, p.steps.length);
		this.#next = Math.max(this.#next, p.next);
	}

	/** The verdict is in. Whatever is left of the bar fills at the minimum pace. */
	finish(now: number) {
		if (this.#done) return;
		this.#done = true;
		const last = this.#queue.at(-1)?.to ?? this.#from;
		if (last < 1) this.#push(1, 0, now);
	}

	#push(to: number, ms: number, now: number) {
		if (!this.#queue.length) {
			this.#from = Math.max(this.#from, this.#shown);
			this.#start = now;
		}
		const last = this.#queue.at(-1)?.to ?? this.#from;
		if (to <= last) return;
		this.#queue.push({ to, ms: Math.max(ms, (to - last) * MIN_BAR_MS) });
	}

	/** True once the bar has reached the end after `finish`. */
	settled(now: number) {
		this.at(now);
		return this.#done && !this.#queue.length;
	}

	/** The bar's position at `now`, from 0 to 1. */
	at(now: number): number {
		return (this.#shown = this.#position(now));
	}

	#position(now: number): number {
		// Catch up when the judge is far ahead, so the verdict never waits long on the animation.
		const behind = this.#queue.reduce((a, s) => a + s.ms, 0) - (now - this.#start);
		const speed = behind > MAX_LAG_MS ? behind / MAX_LAG_MS : 1;
		while (this.#queue.length) {
			const seg = this.#queue[0];
			const t = ((now - this.#start) * speed) / seg.ms;
			if (t < 1) return this.#from + (seg.to - this.#from) * t;
			this.#from = seg.to;
			this.#start += seg.ms / speed;
			this.#queue.shift();
			this.#idleSince = this.#start;
		}
		if (this.#done) return this.#from;
		// The judge is on a test: creep toward where it ends, slowing as it gets close.
		const gap = Math.max(0, this.#next - this.#from);
		if (!gap) return this.#from;
		const waited = Math.max(0, now - (this.#idleSince ?? now));
		const tau = Math.max(400, gap * MIN_BAR_MS * 2);
		return this.#from + gap * 0.85 * (1 - Math.exp(-waited / tau));
	}
}
