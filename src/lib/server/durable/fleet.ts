/**
 * JudgeFleet: one instance for the whole site, named "fleet". It counts running judge containers
 * and refuses new ones past the site cap, because containers cost money while they run
 * (CLAUDE.md). The cap is a site admin setting stored here, never above MAX_JUDGES from
 * wrangler.jsonc.
 *
 * A slot takes a seat before starting its container, heartbeats while it runs, and gives the seat
 * back when the container stops. Seats without a heartbeat expire, so a slot that vanished can't
 * hold one forever.
 *
 * Seats remember whether their slot is idle. When the fleet is full and a slot has real work, it
 * takes an idle slot's seat, and that slot stops its container. Otherwise a warm judge with
 * nothing to do could hold the last seat while sample runs wait in the other lane.
 *
 * The fleet also remembers when it last turned each room's judge away, so contest admins can see
 * that the site cap is holding them back.
 */
import { DurableObject } from 'cloudflare:workers';
import { roomStub, slotStub, maxJudges } from '../judging/stubs.ts';
import { parseSlotName, PRACTICE_ROOM } from '../judging/rules.ts';
import {
	capOf,
	DEFAULT_FLEET_CONFIG,
	overCap,
	takeSeat,
	type FleetConfig,
	type Seat,
	type Seats
} from '../judging/seats.ts';

/** Refusals older than this are forgotten. */
const REFUSED_MS = 60 * 60_000;
/** A contest's staff hear about refusals at most this often. */
const REFUSAL_NOTICE_MS = 5 * 60_000;

/** When the fleet last turned a room's judge away, and how often in the last hour. */
export type Refusal = { at: number; count: number };

export type FleetSnapshot = {
	cap: number;
	ceiling: number;
	config: FleetConfig;
	seats: ({ slot: string } & Seat)[];
	refused: Record<string, Refusal>;
};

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

	/** The site admin's settings. */
	config(): FleetConfig {
		const c = this.ctx.storage.kv.get<FleetConfig>('config');
		return {
			...DEFAULT_FLEET_CONFIG,
			...c,
			practice: { ...DEFAULT_FLEET_CONFIG.practice, ...c?.practice }
		};
	}

	private cap() {
		return capOf(this.config(), maxJudges(this.env));
	}

	/**
	 * Saves the site admin's settings. A lower cap stops containers until the fleet fits: idle
	 * ones first, then busy ones, whose jobs go back on the queue.
	 */
	setConfig(config: FleetConfig, now = Date.now()): string[] {
		this.ctx.storage.kv.put('config', config);
		const seats = this.seats(now);
		const stop = overCap(seats, this.cap());
		for (const slot of stop) seats.delete(slot);
		this.save(seats);
		for (const slot of stop) this.stopSlot(slot, 'the site judge limit went down');
		return stop;
	}

	private stopSlot(name: string, reason: string) {
		this.ctx.waitUntil(
			slotStub(this.env, name)
				.stop(name, reason)
				.catch((e: unknown) => console.error('stopping judge failed', name, e))
		);
	}

	/**
	 * Takes or renews a seat. False when the fleet is full. With `work`, an idle slot's seat can
	 * be taken, and that slot is told to stop its container.
	 */
	acquire(slot: string, work = false, now = Date.now()): boolean {
		const seats = this.seats(now);
		const r = takeSeat(seats, slot, this.cap(), work, now);
		this.save(seats);
		if (r.evicted) {
			const name = r.evicted;
			this.ctx.waitUntil(
				slotStub(this.env, name)
					.evicted(name)
					.catch((e: unknown) => console.error('evicting judge failed', name, e))
			);
		}
		// Only a judge with work in hand counts as held back. Warming is allowed to fail.
		if (!r.ok && work) this.refuse(slot, now);
		return r.ok;
	}

	private refuse(slot: string, now: number) {
		const room = parseSlotName(slot)?.room;
		if (!room) return;
		const all = this.refusals(now);
		const prev = all[room];
		all[room] = { at: now, count: (prev?.count ?? 0) + 1 };
		this.ctx.storage.kv.put('refused', all);
		// Tell the contest's staff, at most once every few minutes while it keeps happening.
		if (room !== PRACTICE_ROOM && (!prev || now - prev.at > REFUSAL_NOTICE_MS)) {
			this.ctx.waitUntil(
				roomStub(this.env, room)
					.judgeRefused(room, now)
					.catch((e: unknown) => console.error('telling the room failed', room, e))
			);
		}
	}

	private refusals(now: number): Record<string, Refusal> {
		const all = this.ctx.storage.kv.get<Record<string, Refusal>>('refused') ?? {};
		for (const [room, r] of Object.entries(all)) if (now - r.at > REFUSED_MS) delete all[room];
		return all;
	}

	/** Keeps a seat without changing whether it's idle. False if it was lost. */
	heartbeat(slot: string, now = Date.now()): boolean {
		return this.acquire(slot, false, now);
	}

	/** The slot finished its work and is waiting, so waiting work may take its seat. */
	idle(slot: string, now = Date.now()) {
		const seats = this.seats(now);
		const seat = seats.get(slot);
		if (!seat) return;
		seats.set(slot, { ...seat, idle: true });
		this.save(seats);
	}

	/** The slot's container is up, at this instance size. */
	started(slot: string, size: string, now = Date.now()) {
		const seats = this.seats(now);
		const seat = seats.get(slot);
		if (!seat) return;
		seats.set(slot, { ...seat, size });
		this.save(seats);
	}

	release(slot: string, now = Date.now()) {
		const seats = this.seats(now);
		seats.delete(slot);
		this.save(seats);
	}

	/** Everything the Judges pages show. */
	snapshot(now = Date.now()): FleetSnapshot {
		return {
			cap: this.cap(),
			ceiling: maxJudges(this.env),
			config: this.config(),
			seats: [...this.seats(now)]
				.map(([slot, s]) => ({ slot, ...s }))
				.sort((a, b) => a.slot.localeCompare(b.slot)),
			refused: this.refusals(now)
		};
	}
}
