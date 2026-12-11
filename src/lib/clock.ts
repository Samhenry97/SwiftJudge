/**
 * The contest clock (PLAN.md section 10). Contest time is wall time since the start, minus
 * pauses. The server is the only clock: it sends `ClockState` with its own `now`, and browsers
 * correct for the gap. Safe to import in the browser.
 */

export type Pause = { pausedAt: number; resumedAt: number | null };

export type ClockInput = {
	/** Null for a permanent open contest. */
	startsAt: number | null;
	durationMs: number | null;
	/** Contest time when the public board freezes, or null for no freeze. */
	freezeAtMs: number | null;
	pauses: Pause[];
};

export type Phase = 'permanent' | 'before' | 'running' | 'paused' | 'over';

export type ClockState = ClockInput & {
	phase: Phase;
	/** The server's time when this was made. */
	now: number;
	/** Contest time now. Null before the start or with no start. */
	elapsedMs: number | null;
	/** Contest time left, or null when there's no end. */
	remainingMs: number | null;
	/** Wall time of the end, if nothing else pauses. Null while paused or with no end. */
	endsAt: number | null;
	/** Whether the public board is past its freeze now. */
	frozen: boolean;
};

/** Paused wall time before `wall`, including a pause still open. */
function pausedBefore(pauses: Pause[], wall: number): number {
	let total = 0;
	for (const p of pauses) {
		if (p.pausedAt >= wall) continue;
		total += Math.min(p.resumedAt ?? wall, wall) - p.pausedAt;
	}
	return total;
}

export const isPaused = (pauses: Pause[]) => pauses.some((p) => p.resumedAt === null);

/** Contest time at a wall time, or null before the start or with no start. */
export function contestTimeAt(c: ClockInput, wall: number): number | null {
	if (c.startsAt === null || wall < c.startsAt) return null;
	return wall - c.startsAt - pausedBefore(c.pauses, wall);
}

export function clockState(c: ClockInput, now: number): ClockState {
	const base = { ...c, now };
	if (c.startsAt === null) {
		return {
			...base,
			phase: 'permanent',
			elapsedMs: null,
			remainingMs: null,
			endsAt: null,
			frozen: false
		};
	}
	const elapsed = contestTimeAt(c, now);
	if (elapsed === null) {
		return {
			...base,
			phase: 'before',
			elapsedMs: null,
			remainingMs: c.durationMs,
			endsAt: c.durationMs === null ? null : c.startsAt + c.durationMs + pausedTotal(c.pauses),
			frozen: false
		};
	}
	const paused = isPaused(c.pauses);
	const over = c.durationMs !== null && elapsed >= c.durationMs;
	const remaining = c.durationMs === null ? null : Math.max(0, c.durationMs - elapsed);
	return {
		...base,
		phase: over ? 'over' : paused ? 'paused' : 'running',
		elapsedMs: c.durationMs === null ? elapsed : Math.min(elapsed, c.durationMs),
		remainingMs: remaining,
		endsAt: paused || remaining === null ? null : now + remaining,
		frozen: c.freezeAtMs !== null && elapsed >= c.freezeAtMs
	};
}

/** Paused time in closed pauses. */
function pausedTotal(pauses: Pause[]) {
	return pauses.reduce((t, p) => t + (p.resumedAt === null ? 0 : p.resumedAt - p.pausedAt), 0);
}

/**
 * Whether a team's submission at contest time `t` counts for the board. Per-team extensions
 * (section 10) push back only that team's end.
 */
export const countsForBoard = (c: ClockInput, t: number | null, extensionMs = 0) =>
	c.durationMs === null || t === null || t <= c.durationMs + extensionMs;

/** Whether a submission at contest time `t` falls inside the freeze. */
export const inFreeze = (c: ClockInput, t: number | null) =>
	c.freezeAtMs !== null && t !== null && t >= c.freezeAtMs;

/**
 * Wall time when the contest ends for a team with this extension, if nothing else pauses. Null
 * while paused or with no end.
 */
export function endsAtFor(c: ClockInput, now: number, extensionMs = 0): number | null {
	const s = clockState(c, now);
	if (s.phase === 'paused' || c.startsAt === null || c.durationMs === null) return null;
	if (s.phase === 'before') return s.endsAt === null ? null : s.endsAt + extensionMs;
	const elapsed = contestTimeAt(c, now)!;
	return now + (c.durationMs + extensionMs - elapsed);
}

/**
 * Whether teams can see a contest's problems: after the start, or any time in a permanent open
 * contest. A private contest with no start never opens, the same rule submissions follow.
 */
export function problemsOpen(contest: { visibility: string }, clock: ClockInput, now: number) {
	if (clock.startsAt === null) return contest.visibility === 'open';
	return clockState(clock, now).phase !== 'before';
}

/** "1:05:09" or "5:09", for contest times and countdowns. */
export function formatClock(ms: number): string {
	const total = Math.max(0, Math.floor(ms / 1000));
	const h = Math.floor(total / 3600);
	const m = Math.floor((total % 3600) / 60);
	const s = total % 60;
	const mm = String(m).padStart(h ? 2 : 1, '0');
	return `${h ? `${h}:` : ''}${mm}:${String(s).padStart(2, '0')}`;
}

/** "4:00", hours and minutes, for freeze times and solve times on the board. */
export function formatHm(ms: number): string {
	const total = Math.max(0, Math.floor(ms / 60_000));
	return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;
}
