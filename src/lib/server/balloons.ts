/**
 * Balloons (PLAN.md section 11). The contest room calls `syncBalloons` after it rebuilds the
 * boards, so balloons follow the board whatever changed it: a verdict, an override, a rejudge or
 * an unfreeze. Runners claim and deliver them on the Balloons page.
 */
import { and, asc, desc, eq, isNotNull, isNull, or, sql } from 'drizzle-orm';
import type { BatchItem } from 'drizzle-orm/batch';
import type { Db } from './db/index.ts';
import { balloons, contestProblems, teams } from './db/schema.ts';
import { ulid } from './ids.ts';
import { runBatch } from './problems.ts';
import type { Board } from '../board.ts';
import type { BoardState } from './board.ts';
import type { Viewer } from './session.ts';
import { actorOf } from './judging/review.ts';

type Solve = { teamId: string; problemId: string; first: boolean };

/**
 * Solves that should have a balloon: official teams only. During the freeze the public board is
 * used when the contest stops balloons then, so frozen solves wait for the unfreeze.
 */
export function balloonSolves(state: BoardState): Solve[] {
	const board: Board = state.settings.balloonsDuringFreeze ? state.judge : state.public;
	// First solves come from the judge board, which sees every result.
	const firsts = new Set<string>();
	for (const r of state.judge.rows) {
		for (const [p, c] of Object.entries(r.cells)) if (c.first) firsts.add(`${r.teamId}/${p}`);
	}
	const out: Solve[] = [];
	for (const r of board.rows) {
		if (r.unofficial) continue;
		for (const [problemId, c] of Object.entries(r.cells)) {
			if (!c.solved) continue;
			out.push({ teamId: r.teamId, problemId, first: firsts.has(`${r.teamId}/${problemId}`) });
		}
	}
	return out;
}

/** A short key for a set of solves, so the room only writes when something changed. */
export const solvesKey = (solves: Solve[]) =>
	solves
		.map((s) => `${s.teamId}/${s.problemId}${s.first ? '!' : ''}`)
		.sort()
		.join(',');

/**
 * Makes the balloons match the solves. New solves get a balloon. A solve that went away revokes
 * its balloon, and one that comes back is live again: a fresh delivery if the old balloon never
 * reached the team or was taken back.
 */
export async function syncBalloons(db: Db, contestId: string, solves: Solve[], now = Date.now()) {
	const rows = await db
		.select({
			id: balloons.id,
			teamId: balloons.teamId,
			problemId: balloons.problemId,
			firstSolve: balloons.firstSolve,
			deliveredAt: balloons.deliveredAt,
			revokedAt: balloons.revokedAt,
			returnedAt: balloons.returnedAt
		})
		.from(balloons)
		.where(eq(balloons.contestId, contestId));
	const have = new Map(rows.map((r) => [`${r.teamId}/${r.problemId}`, r]));
	const want = new Map(solves.map((s) => [`${s.teamId}/${s.problemId}`, s]));
	const writes: BatchItem<'sqlite'>[] = [];
	for (const [k, s] of want) {
		const b = have.get(k);
		if (!b) {
			writes.push(
				db
					.insert(balloons)
					.values({
						id: ulid(),
						contestId,
						teamId: s.teamId,
						problemId: s.problemId,
						firstSolve: s.first
					})
					.onConflictDoNothing()
			);
			continue;
		}
		if (b.revokedAt !== null) {
			// Back again. A balloon the team still holds stays delivered.
			const stillThere = b.deliveredAt !== null && b.returnedAt === null;
			writes.push(
				db
					.update(balloons)
					.set(
						stillThere
							? { revokedAt: null, firstSolve: s.first }
							: {
									revokedAt: null,
									returnedAt: null,
									deliveredAt: null,
									claimedBy: null,
									claimedByName: null,
									claimedAt: null,
									firstSolve: s.first
								}
					)
					.where(eq(balloons.id, b.id))
			);
		} else if (b.firstSolve !== s.first) {
			writes.push(db.update(balloons).set({ firstSolve: s.first }).where(eq(balloons.id, b.id)));
		}
	}
	for (const [k, b] of have) {
		if (want.has(k) || b.revokedAt !== null) continue;
		writes.push(
			db.update(balloons).set({ revokedAt: now, firstSolve: false }).where(eq(balloons.id, b.id))
		);
	}
	for (let i = 0; i < writes.length; i += 50) {
		await runBatch(db, writes.slice(i, i + 50));
	}
	return writes.length;
}

export type BalloonRow = {
	id: string;
	teamName: string;
	alias: string | null;
	seat: string | null;
	problemId: string;
	letter: string;
	firstSolve: boolean;
	claimedBy: string | null;
	claimedByName: string | null;
	deliveredAt: number | null;
	revokedAt: number | null;
	returnedAt: number | null;
	createdAt: number;
};

/**
 * The balloons runners still have work on: waiting, claimed, or delivered and then revoked. Also
 * the most recent deliveries, so a runner can check what went out.
 */
export async function listBalloons(db: Db, contestId: string) {
	const cols = {
		id: balloons.id,
		teamName: teams.name,
		alias: teams.alias,
		seat: teams.seat,
		problemId: balloons.problemId,
		letter: contestProblems.letter,
		firstSolve: balloons.firstSolve,
		claimedBy: balloons.claimedBy,
		claimedByName: balloons.claimedByName,
		deliveredAt: balloons.deliveredAt,
		revokedAt: balloons.revokedAt,
		returnedAt: balloons.returnedAt,
		createdAt: balloons.createdAt
	};
	const base = () =>
		db
			.select(cols)
			.from(balloons)
			.innerJoin(teams, eq(teams.id, balloons.teamId))
			.innerJoin(
				contestProblems,
				and(
					eq(contestProblems.contestId, balloons.contestId),
					eq(contestProblems.problemId, balloons.problemId)
				)
			);
	const [open, done] = await Promise.all([
		base()
			.where(
				and(
					eq(balloons.contestId, contestId),
					or(
						and(isNull(balloons.revokedAt), isNull(balloons.deliveredAt)),
						and(
							isNotNull(balloons.revokedAt),
							isNotNull(balloons.deliveredAt),
							isNull(balloons.returnedAt)
						)
					)
				)
			)
			.orderBy(asc(balloons.createdAt)),
		base()
			.where(
				and(
					eq(balloons.contestId, contestId),
					isNotNull(balloons.deliveredAt),
					or(isNull(balloons.revokedAt), isNotNull(balloons.returnedAt))
				)
			)
			.orderBy(desc(balloons.deliveredAt))
			.limit(50)
	]);
	return { open: open as BalloonRow[], done: done as BalloonRow[] };
}

type Result = { ok: true } | { ok: false; error: string };
const changed = (r: { meta: { changes: number } }, error: string): Result =>
	r.meta.changes ? { ok: true } : { ok: false, error };

/** Claims a waiting balloon. Fails if another runner got there first. */
export async function claimBalloon(db: Db, contestId: string, id: string, by: Viewer) {
	const r = actorOf(by);
	const res = await db
		.update(balloons)
		.set({ claimedBy: r.id, claimedByName: r.name, claimedAt: Date.now() })
		.where(
			and(
				eq(balloons.id, id),
				eq(balloons.contestId, contestId),
				isNull(balloons.claimedBy),
				isNull(balloons.deliveredAt),
				isNull(balloons.revokedAt)
			)
		);
	return changed(res, 'Another runner has that one, or it was taken back.');
}

/** Hands a claimed balloon back to the queue. */
export async function releaseBalloon(db: Db, contestId: string, id: string, by: Viewer) {
	const res = await db
		.update(balloons)
		.set({ claimedBy: null, claimedByName: null, claimedAt: null })
		.where(
			and(
				eq(balloons.id, id),
				eq(balloons.contestId, contestId),
				eq(balloons.claimedBy, actorOf(by).id),
				isNull(balloons.deliveredAt)
			)
		);
	return changed(res, "That balloon isn't yours to hand back.");
}

/**
 * Marks a balloon delivered. Any runner can, so a delivery isn't stuck when the runner who
 * claimed it moves on.
 */
export async function deliverBalloon(db: Db, contestId: string, id: string, by: Viewer) {
	const r = actorOf(by);
	const res = await db
		.update(balloons)
		.set({
			deliveredAt: Date.now(),
			claimedBy: sql`coalesce(${balloons.claimedBy}, ${r.id})`,
			claimedByName: sql`coalesce(${balloons.claimedByName}, ${r.name})`
		})
		.where(
			and(
				eq(balloons.id, id),
				eq(balloons.contestId, contestId),
				isNull(balloons.deliveredAt),
				isNull(balloons.revokedAt)
			)
		);
	return changed(res, 'That balloon was already delivered or taken back.');
}

/** A revoked balloon was taken back from the team. */
export async function returnBalloon(db: Db, contestId: string, id: string) {
	const res = await db
		.update(balloons)
		.set({ returnedAt: Date.now() })
		.where(
			and(
				eq(balloons.id, id),
				eq(balloons.contestId, contestId),
				isNotNull(balloons.revokedAt),
				isNotNull(balloons.deliveredAt),
				isNull(balloons.returnedAt)
			)
		);
	return changed(res, "That balloon doesn't need taking back.");
}
