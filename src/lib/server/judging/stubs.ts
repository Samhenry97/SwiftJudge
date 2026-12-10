/** Typed stubs for the judging Durable Objects. */
import type { ContestRoom } from '../durable/room.ts';
import type { JudgeFleet } from '../durable/fleet.ts';
import type { JudgeSlot } from '../durable/slot.ts';
import { PRACTICE_ROOM } from './rules.ts';

export const roomStub = (env: Env, room: string) =>
	(env.CONTEST_ROOM as unknown as DurableObjectNamespace<ContestRoom>).getByName(room);

export const slotStub = (env: Env, name: string) =>
	(env.JUDGE_SLOT as unknown as DurableObjectNamespace<JudgeSlot>).getByName(name);

export const fleetStub = (env: Env) =>
	(env.JUDGE_FLEET as unknown as DurableObjectNamespace<JudgeFleet>).getByName('fleet');

/** The most judge containers that may run at once, from MAX_JUDGES. */
export const maxJudges = (env: Env) => {
	const n = Number(env.MAX_JUDGES);
	return Number.isInteger(n) && n >= 0 ? Math.min(n, 64) : 0;
};

/**
 * Tells a contest's room there's new work. Used as `enqueue` for createSubmission. `vite dev`
 * has no Durable Objects, so there it only logs.
 */
export async function pokeRoom(env: Env, contestId: string | null) {
	const room = contestId ?? PRACTICE_ROOM;
	await roomStub(env, room).poke(room);
}
