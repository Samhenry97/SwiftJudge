/** Judging rules that don't touch the database, so they're easy to test. */
import { isVerdict, PUBLISHABLE_VERDICTS, type PublishableVerdict } from '../../verdicts.ts';
import { MAX_POOL, type Settings } from '../../settings.ts';
import { clockState, type ClockInput } from '../../clock.ts';

/**
 * Whether a verdict is published straight away or held for a judge (PLAN.md section 4.5).
 * Practice verdicts are always published (section 6.2). Judging Errors always hold in contests,
 * and so does a Presentation Error from extra text around the right answer.
 */
export function decidePublish(input: {
	verdict: string;
	forceHold: boolean;
	practice: boolean;
	publish: Settings['publish'];
}): boolean {
	if (input.practice) return true;
	if (!isVerdict(input.verdict) || input.verdict === 'JE') return false;
	if (input.forceHold) return false;
	if (!(PUBLISHABLE_VERDICTS as readonly string[]).includes(input.verdict)) return false;
	return input.publish[input.verdict as PublishableVerdict] === 'auto';
}

/**
 * Publishing after a rejudge. An unchanged verdict keeps its state, so a judge's earlier
 * confirmation isn't undone. A changed one follows the usual rules.
 */
export function publishAfterRejudge(
	old: { verdict: string | null; published: boolean },
	next: Parameters<typeof decidePublish>[0]
): boolean {
	if (old.verdict === next.verdict) return old.published;
	return decidePublish(next);
}

/** A crashed or vanished judge gives the job back. After this many tries it's a Judging Error. */
export const MAX_ATTEMPTS = 3;

/** How long a slot holds a job without checking in. Slots renew every minute while judging. */
export const LEASE_MS = 3 * 60_000;

/** A judge's claim on a held submission lapses after this long without activity. */
export const CLAIM_MS = 10 * 60_000;

/** The most sample run judges practice may have. Site admins pick the size up to this. */
export const MAX_PRACTICE_POOL = 8;
export const PRACTICE_ROOM = 'practice';

export type Lane = 'judge' | 'box';

export type Pools = { judge: number; box: number };

const clamp = (n: number, max: number) => Math.max(0, Math.min(max, Math.floor(n)));

/** Pool sizes, clamped so a bad setting can't start more than the hard maximum. */
export function poolsFor(settings: Pick<Settings, 'pools'>): Pools {
	return {
		judge: clamp(settings.pools.judge, MAX_POOL.judge),
		box: clamp(settings.pools.box, MAX_POOL.box)
	};
}

/** How many of each pool stay warm. Null in the settings means the whole pool. */
export function warmFor(settings: Pick<Settings, 'warm'>, pools: Pools): Pools {
	const n = (w: number | null, pool: number) => (w === null ? pool : clamp(w, pool));
	return { judge: n(settings.warm.judge, pools.judge), box: n(settings.warm.box, pools.box) };
}

/** Practice only judges in the box lane, sized from the site's judge settings. */
export function practicePools(practice: { box: number; warm: number }): {
	pools: Pools;
	warm: Pools;
} {
	const box = clamp(practice.box, MAX_PRACTICE_POOL);
	return { pools: { judge: 0, box }, warm: { judge: 0, box: clamp(practice.warm, box) } };
}

/** Fixed slot names, so slots can only ever exist under names we choose (PLAN.md section 1). */
export const slotName = (room: string, lane: Lane, index: number) => `${room}-${lane}-${index}`;

export function parseSlotName(name: string): { room: string; lane: Lane; index: number } | null {
	const m = /^([A-Za-z0-9]+)-(judge|box)-(\d+)$/.exec(name);
	if (!m) return null;
	return { room: m[1], lane: m[2] as Lane, index: Number(m[3]) };
}

/**
 * Whether the pool should be warm now: from `leadMs` before the start to the end, pauses
 * included. Permanent contests (no start) start judges on demand instead.
 */
export function shouldWarm(c: ClockInput, now: number, leadMs: number): boolean {
	if (c.startsAt === null || c.durationMs === null) return false;
	const s = clockState(c, now);
	if (s.phase === 'before') return now >= c.startsAt - leadMs;
	return s.phase === 'running' || s.phase === 'paused';
}

/**
 * Wait before the next submission is allowed, in seconds, or 0. `recent` holds the creation times
 * of this team's submissions to the problem inside the window.
 */
export function rateLimitWait(
	recent: number[],
	rate: { count: number; seconds: number },
	now: number
): number {
	const windowMs = rate.seconds * 1000;
	const inside = recent.filter((t) => t > now - windowMs).sort((a, b) => a - b);
	if (inside.length < rate.count) return 0;
	const oldest = inside[inside.length - rate.count];
	return Math.max(1, Math.ceil((oldest + windowMs - now) / 1000));
}
