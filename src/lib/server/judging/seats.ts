/** Seat rules for JudgeFleet (durable/fleet.ts), kept apart so they can be tested. */

/** Seats last this long without a heartbeat. Slots heartbeat every minute. */
export const SEAT_MS = 3 * 60_000;

export type Seat = { exp: number; idle: boolean };
export type Seats = Map<string, Seat>;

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
		seats.set(slot, { exp: now + SEAT_MS, idle: work ? false : (mine?.idle ?? true) });
		return { ok: true, evicted: null };
	}
	if (!work) return { ok: false, evicted: null };
	// The idle seat whose heartbeat is oldest goes first.
	const victim = [...seats].filter(([, s]) => s.idle).sort((a, b) => a[1].exp - b[1].exp)[0];
	if (!victim) return { ok: false, evicted: null };
	seats.delete(victim[0]);
	seats.set(slot, { exp: now + SEAT_MS, idle: false });
	return { ok: true, evicted: victim[0] };
}
