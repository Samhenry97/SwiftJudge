/**
 * The test box query log (PLAN.md section 7.2), separate from the audit log.
 *
 * Storage stays bounded. Each asker and problem keeps the start of the input and output for only
 * its newest `KEPT` queries. Contests keep a small row for every older query, because query
 * penalties count the queries sent before the solve. Practice has no penalties, so its older rows
 * are deleted. The query cap reads `testbox_counts`, which never goes down, so pruning can't hand
 * anyone extra queries.
 */
import { and, desc, eq, isNotNull, isNull, notInArray, sql } from 'drizzle-orm';
import type { Db } from '../db/index.ts';
import { testboxCounts, testboxQueries } from '../db/schema.ts';
import { ulid } from '../ids.ts';
import type { RunResult } from './protocol.ts';

/** Who sent a query: a contest team, or an account in practice. From the session, never a form. */
export type Asker = { contestId: string; teamId: string } | { accountId: string };

/** How many queries per asker and problem keep their input and output. */
export const KEPT = 20;
/** How much of each input and output is kept. */
export const PREVIEW_BYTES = 4096;

const askerKey = (who: Asker) =>
	'accountId' in who ? `account:${who.accountId}` : `team:${who.teamId}`;

const askerWhere = (who: Asker) =>
	'accountId' in who
		? and(isNull(testboxQueries.contestId), eq(testboxQueries.accountId, who.accountId))
		: and(eq(testboxQueries.contestId, who.contestId), eq(testboxQueries.teamId, who.teamId));

export async function queryCount(db: Db, who: Asker, problemId: string): Promise<number> {
	const [r] = await db
		.select({ n: testboxCounts.count })
		.from(testboxCounts)
		.where(and(eq(testboxCounts.asker, askerKey(who)), eq(testboxCounts.problemId, problemId)));
	return r?.n ?? 0;
}

/** How many queries are left under a cap, or null for no cap. */
export const queriesLeft = (cap: number | null, used: number) =>
	cap === null ? null : Math.max(0, cap - used);

/** The start of a text, at most `PREVIEW_BYTES` of UTF-8, cut between characters. */
export function clip(text: string): string {
	const bytes = new TextEncoder().encode(text);
	if (bytes.byteLength <= PREVIEW_BYTES) return text;
	let end = PREVIEW_BYTES;
	// Back up off UTF-8 continuation bytes so no character is split.
	while (end > 0 && (bytes[end] & 0xc0) === 0x80) end--;
	return new TextDecoder().decode(bytes.subarray(0, end));
}

/** Saves a finished query, counts it, and trims the asker's older queries in one batch. */
export async function logQuery(
	db: Db,
	q: {
		who: Asker;
		problemId: string;
		version: number;
		input: string;
		result: RunResult;
		contestTimeMs?: number | null;
	}
) {
	const id = ulid();
	const mine = and(askerWhere(q.who), eq(testboxQueries.problemId, q.problemId));
	const newest = db
		.select({ id: testboxQueries.id })
		.from(testboxQueries)
		.where(mine)
		.orderBy(desc(testboxQueries.id))
		.limit(KEPT);
	const older = and(mine, notInArray(testboxQueries.id, newest));
	await db.batch([
		db.insert(testboxQueries).values({
			id,
			contestId: 'contestId' in q.who ? q.who.contestId : null,
			teamId: 'teamId' in q.who ? q.who.teamId : null,
			accountId: 'accountId' in q.who ? q.who.accountId : null,
			problemId: q.problemId,
			version: q.version,
			inputBytes: new TextEncoder().encode(q.input).byteLength,
			outputBytes: q.result.stdoutBytes,
			input: clip(q.input),
			output: clip(q.result.stdout),
			verdict: q.result.verdict,
			timeMs: q.result.timeMs,
			contestTimeMs: q.contestTimeMs ?? null
		}),
		db
			.insert(testboxCounts)
			.values({ asker: askerKey(q.who), problemId: q.problemId, count: 1 })
			.onConflictDoUpdate({
				target: [testboxCounts.asker, testboxCounts.problemId],
				set: { count: sql`${testboxCounts.count} + 1` }
			}),
		'accountId' in q.who
			? db.delete(testboxQueries).where(older)
			: db
					.update(testboxQueries)
					.set({ input: null, output: null })
					.where(and(older, isNotNull(testboxQueries.input)))
	]);
	return id;
}

/**
 * Recent queries, newest first. `input` and `output` are null once a query has dropped out of
 * the newest `KEPT` for its team and problem.
 */
export async function recentQueries(
	db: Db,
	where: { who?: Asker; contestId?: string; problemId?: string },
	limit = KEPT
) {
	const rows = await db
		.select()
		.from(testboxQueries)
		.where(
			and(
				where.who ? askerWhere(where.who) : undefined,
				where.contestId ? eq(testboxQueries.contestId, where.contestId) : undefined,
				where.problemId ? eq(testboxQueries.problemId, where.problemId) : undefined
			)
		)
		.orderBy(desc(testboxQueries.id))
		.limit(limit);
	return rows.map((r) => ({
		id: r.id,
		teamId: r.teamId,
		problemId: r.problemId,
		createdAt: r.createdAt,
		contestTimeMs: r.contestTimeMs,
		verdict: r.verdict,
		timeMs: r.timeMs,
		input: r.input,
		inputCut: r.inputBytes > PREVIEW_BYTES,
		output: r.output,
		outputCut: r.outputBytes > PREVIEW_BYTES
	}));
}
