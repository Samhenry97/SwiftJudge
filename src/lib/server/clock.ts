/** Loads a contest's clock (PLAN.md section 10) from D1. */
import { asc, eq } from 'drizzle-orm';
import type { Db } from './db/index.ts';
import { contestPauses } from './db/schema.ts';
import type { ClockInput } from '../clock.ts';

export const loadPauses = (db: Db, contestId: string) =>
	db
		.select({ pausedAt: contestPauses.pausedAt, resumedAt: contestPauses.resumedAt })
		.from(contestPauses)
		.where(eq(contestPauses.contestId, contestId))
		.orderBy(asc(contestPauses.pausedAt));

export async function clockOf(
	db: Db,
	c: { id: string; startsAt: number | null; durationMs: number | null; freezeAtMs: number | null }
): Promise<ClockInput> {
	return {
		startsAt: c.startsAt,
		durationMs: c.durationMs,
		freezeAtMs: c.freezeAtMs,
		pauses: await loadPauses(db, c.id)
	};
}
