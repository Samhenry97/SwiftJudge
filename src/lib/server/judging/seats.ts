/** Seat rules for JudgeFleet (durable/fleet.ts), kept apart so they can be tested. */

/** Seats last this long without a heartbeat. Slots heartbeat every minute. */
export const SEAT_MS = 3 * 60_000;

/** `since` is when the seat was taken, `size` the container's instance size once it started. */
export type Seat = { exp: number; idle: boolean; since?: number; size?: string };
export type Seats = Map<string, Seat>;

/**
 * What a site admin sets on the Judges tab. `cap` is the most containers at once, never above
 * MAX_JUDGES from wrangler.jsonc, and null means MAX_JUDGES itself. Practice has no contest
 * settings, so its pool and warm count live here.
 */
export type FleetConfig = { cap: number | null; practice: { box: number; warm: number } };

export const DEFAULT_FLEET_CONFIG: FleetConfig = { cap: null, practice: { box: 2, warm: 0 } };

/** The cap in effect: the admin's setting, under the hard ceiling from wrangler.jsonc. */
export const capOf = (config: FleetConfig, ceiling: number) =>
	config.cap === null ? ceiling : Math.max(0, Math.min(config.cap, ceiling));

/**
 * Seats to give up so no more than `cap` remain: idle ones first, oldest heartbeat first, then
 * busy ones, newest first, so the job that has run longest gets to finish.
 */
export function overCap(seats: Seats, cap: number): string[] {
	const extra = seats.size - cap;
	if (extra <= 0) return [];
	const ranked = [...seats].sort(([, a], [, b]) => {
		if (a.idle !== b.idle) return a.idle ? -1 : 1;
		return a.idle ? a.exp - b.exp : (b.since ?? 0) - (a.since ?? 0);
	});
	return ranked.slice(0, extra).map(([slot]) => slot);
}

/**
 * Takes or renews a seat. `work` means the slot has a job in hand, which may take an idle seat
 * from another slot when the fleet is full. Returns the slot that lost its seat, if any.
 */
export function takeSeat(
	seats: Seats,
	slot: string,
	max: number,
	work: boolean,
	now: number
): { ok: boolean; evicted: string | null } {
	const mine = seats.get(slot);
	if (mine || seats.size < max) {
		seats.set(slot, {
			...mine,
			exp: now + SEAT_MS,
			idle: work ? false : (mine?.idle ?? true),
			since: mine?.since ?? now
		});
		return { ok: true, evicted: null };
	}
	if (!work) return { ok: false, evicted: null };
	// The idle seat whose heartbeat is oldest goes first.
	const victim = [...seats].filter(([, s]) => s.idle).sort((a, b) => a[1].exp - b[1].exp)[0];
	if (!victim) return { ok: false, evicted: null };
	seats.delete(victim[0]);
	seats.set(slot, { exp: now + SEAT_MS, idle: false, since: now });
	return { ok: true, evicted: victim[0] };
}
