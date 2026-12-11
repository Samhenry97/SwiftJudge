/** Data and actions for the site and contest Judges pages. */
import { inArray } from 'drizzle-orm';
import type { Db } from '../db/index.ts';
import { contests } from '../db/schema.ts';
import { PRACTICE_ROOM, parseSlotName, type Lane } from './rules.ts';
import { fleetStub, roomStub, slotStub } from './stubs.ts';
import type { FleetSnapshot } from '../durable/fleet.ts';

export type JudgeRow = {
	slot: string;
	room: string;
	lane: Lane;
	index: number;
	idle: boolean;
	since: number | null;
	size: string | null;
};

export type RoomStatus = Awaited<ReturnType<ReturnType<typeof roomStub>['status']>>;

function rows(snapshot: FleetSnapshot): JudgeRow[] {
	return snapshot.seats.flatMap((s) => {
		const p = parseSlotName(s.slot);
		if (!p) return [];
		return [
			{
				slot: s.slot,
				room: p.room,
				lane: p.lane,
				index: p.index,
				idle: s.idle,
				since: s.since ?? null,
				size: s.size ?? null
			}
		];
	});
}

/** The fleet, or null when it can't be reached, like `vite dev` run without scripts/dev.mjs. */
async function snapshot(env: Env): Promise<FleetSnapshot | null> {
	return fleetStub(env)
		.snapshot()
		.catch((e: unknown) => {
			console.error('judge fleet unreachable', e);
			return null;
		});
}

const roomStatus = (env: Env, room: string) =>
	roomStub(env, room)
		.status(room)
		.catch(() => null);

/** Everything on the site Judges tab. */
export async function siteJudges(env: Env, db: Db) {
	const snap = await snapshot(env);
	if (!snap) return null;
	const judges = rows(snap);
	const roomIds = [
		...new Set([...judges.map((j) => j.room), ...Object.keys(snap.refused), PRACTICE_ROOM])
	];
	const contestIds = roomIds.filter((r) => r !== PRACTICE_ROOM);
	const [names, statuses] = await Promise.all([
		contestIds.length
			? db
					.select({ id: contests.id, name: contests.name, slug: contests.slug })
					.from(contests)
					.where(inArray(contests.id, contestIds))
			: [],
		Promise.all(roomIds.map((r) => roomStatus(env, r)))
	]);
	const byId = new Map(names.map((c) => [c.id, c]));
	const rooms = roomIds
		.map((id, i) => ({
			id,
			name: id === PRACTICE_ROOM ? 'Practice' : (byId.get(id)?.name ?? 'Unknown contest'),
			slug: id === PRACTICE_ROOM ? null : (byId.get(id)?.slug ?? null),
			status: statuses[i],
			refused: snap.refused[id] ?? null,
			judges: judges.filter((j) => j.room === id)
		}))
		.sort((a, b) => (a.id === PRACTICE_ROOM ? 1 : b.id === PRACTICE_ROOM ? -1 : 0));
	return {
		cap: snap.cap,
		ceiling: snap.ceiling,
		config: snap.config,
		running: judges.length,
		rooms
	};
}

/** Everything on a contest's Judges tab. Only this contest's containers, never other contests'. */
export async function contestJudges(env: Env, contestId: string) {
	const [snap, status] = await Promise.all([snapshot(env), roomStatus(env, contestId)]);
	if (!snap) return null;
	return {
		cap: snap.cap,
		running: snap.seats.length,
		judges: rows(snap).filter((j) => j.room === contestId),
		refused: snap.refused[contestId] ?? null,
		status
	};
}

/** Stops one container. The caller checks the viewer may stop judges in the slot's room. */
export async function stopJudge(env: Env, slot: string, reason: string) {
	await slotStub(env, slot).stop(slot, reason);
}
