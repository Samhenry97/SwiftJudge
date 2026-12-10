/**
 * JudgeFleet: one instance for the whole site, named "fleet". It counts running judge containers
 * and refuses new ones past MAX_JUDGES, because containers cost money while they run (CLAUDE.md).
 *
 * A slot takes a seat before starting its container, heartbeats while it runs, and gives the seat
 * back when the container stops. Seats without a heartbeat expire, so a slot that vanished can't
 * hold one forever.
 */
import { DurableObject } from 'cloudflare:workers';

/** Seats last this long without a heartbeat. Slots heartbeat every minute. */
export const SEAT_MS = 3 * 60_000;

export class JudgeFleet extends DurableObject<Env> {
	private seats(now: number): Map<string, number> {
		const all = this.ctx.storage.kv.get<Record<string, number>>('seats') ?? {};
		return new Map(Object.entries(all).filter(([, exp]) => exp > now));
	}

	private save(seats: Map<string, number>) {
		this.ctx.storage.kv.put('seats', Object.fromEntries(seats));
	}

	/** Takes or renews a seat. False when the fleet is full. */
	acquire(slot: string, max: number, now = Date.now()): boolean {
		const seats = this.seats(now);
		if (!seats.has(slot) && seats.size >= max) {
			this.save(seats);
			return false;
		}
		seats.set(slot, now + SEAT_MS);
		this.save(seats);
		return true;
	}

	/** Keeps a seat. False if it had expired and the fleet filled up meanwhile. */
	heartbeat(slot: string, max: number, now = Date.now()): boolean {
		return this.acquire(slot, max, now);
	}

	release(slot: string, now = Date.now()) {
		const seats = this.seats(now);
		seats.delete(slot);
		this.save(seats);
	}

	/** Running slots, for the judge pages and for checking costs. */
	list(now = Date.now()): string[] {
		return [...this.seats(now).keys()].sort();
	}
}
