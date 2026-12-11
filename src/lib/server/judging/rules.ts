/** Judging rules that don't touch the database, so they're easy to test. */
import { isVerdict, PUBLISHABLE_VERDICTS, type PublishableVerdict } from '../../verdicts.ts';
import { MAX_POOL, type Settings } from '../../settings.ts';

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

/** Practice has no contest settings, so its pool is fixed and small. */
export const PRACTICE_POOL = 2;
export const PRACTICE_ROOM = 'practice';

export type Lane = 'judge' | 'box';

export type Pools = { judge: number; box: number };

/** Pool sizes, clamped so a bad setting can't start more than the hard maximum. */
export function poolsFor(settings: Pick<Settings, 'pools'> | null): Pools {
	if (!settings) return { judge: 0, box: PRACTICE_POOL };
	const clamp = (n: number, max: number) => Math.max(0, Math.min(max, Math.floor(n)));
	return {
		judge: clamp(settings.pools.judge, MAX_POOL.judge),
		box: clamp(settings.pools.box, MAX_POOL.box)
	};
}

/** Fixed slot names, so slots can only ever exist under names we choose (PLAN.md section 1). */
export const slotName = (room: string, lane: Lane, index: number) => `${room}-${lane}-${index}`;

export function parseSlotName(name: string): { room: string; lane: Lane; index: number } | null {
	const m = /^([A-Za-z0-9]+)-(judge|box)-(\d+)$/.exec(name);
	if (!m) return null;
	return { room: m[1], lane: m[2] as Lane, index: Number(m[3]) };
}

/** A contest's start and end, when it has them. Pauses arrive with the clock in step 7. */
export function contestWindow(c: { startsAt: number | null; durationMs: number | null }) {
	if (c.startsAt === null) return { startsAt: null, endsAt: null };
	return {
		startsAt: c.startsAt,
		endsAt: c.durationMs === null ? null : c.startsAt + c.durationMs
	};
}

/**
 * Whether the pool should be warm now: from a couple of minutes before the start to the end.
 * Permanent contests (no start) start judges on demand instead.
 */
export function shouldWarm(
	c: { startsAt: number | null; durationMs: number | null },
	now: number
): boolean {
	const { startsAt, endsAt } = contestWindow(c);
	if (startsAt === null || endsAt === null) return false;
	return now >= startsAt - 2 * 60_000 && now < endsAt;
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
