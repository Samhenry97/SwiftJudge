/**
 * JudgeFleet: one instance for the whole site, named "fleet". It counts running judge containers
 * and refuses new ones past MAX_JUDGES, because containers cost money while they run (CLAUDE.md).
 *
 * A slot takes a seat before starting its container, heartbeats while it runs, and gives the seat
 * back when the container stops. Seats without a heartbeat expire, so a slot that vanished can't
 * hold one forever.
 *
 * Seats remember whether their slot is idle. When the fleet is full and a slot has real work, it
 * takes an idle slot's seat, and that slot stops its container. Otherwise a warm judge with
 * nothing to do could hold the last seat while sample runs wait in the other lane.
 */
import { DurableObject } from 'cloudflare:workers';
import { slotStub } from '../judging/stubs.ts';
import { takeSeat, type Seat, type Seats } from '../judging/seats.ts';

export class JudgeFleet extends DurableObject<Env> {
	private seats(now: number): Seats {
		const all =
			this.ctx.storage.kv.get<Record<string, Seat | number>>('seats') ??
			({} as Record<string, Seat>);
		const out: Seats = new Map();
		for (const [slot, s] of Object.entries(all)) {
			// Seats saved before idle tracking were plain expiry times.
			const seat = typeof s === 'number' ? { exp: s, idle: false } : s;
			if (seat.exp > now) out.set(slot, seat);
		}
		return out;
	}

	private save(seats: Seats) {
		this.ctx.storage.kv.put('seats', Object.fromEntries(seats));
	}

	/**
	 * Takes or renews a seat. False when the fleet is full. With `work`, an idle slot's seat can
	 * be taken, and that slot is told to stop its container.
	 */
	acquire(slot: string, max: number, work = false, now = Date.now()): boolean {
		const seats = this.seats(now);
		const r = takeSeat(seats, slot, max, work, now);
		this.save(seats);
		if (r.evicted) {
			const name = r.evicted;
			this.ctx.waitUntil(
				slotStub(this.env, name)
					.evicted(name)
					.catch((e: unknown) => console.error('evicting judge failed', name, e))
			);
		}
		return r.ok;
	}

	/** Keeps a seat without changing whether it's idle. False if it was lost. */
	heartbeat(slot: string, max: number, now = Date.now()): boolean {
		return this.acquire(slot, max, false, now);
	}

	/** The slot finished its work and is waiting, so waiting work may take its seat. */
	idle(slot: string, now = Date.now()) {
		const seats = this.seats(now);
		const seat = seats.get(slot);
		if (!seat) return;
		seats.set(slot, { ...seat, idle: true });
		this.save(seats);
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
