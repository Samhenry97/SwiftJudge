/**
 * The test box query log (PLAN.md section 7.2). Every query and answer is kept so judges can see
 * how a team worked a problem out. This is separate from the audit log. Inputs and outputs live
 * in R2 under `testbox/<id>/`.
 */
import { and, desc, eq, isNull, sql } from 'drizzle-orm';
import type { Db } from '../db/index.ts';
import { testboxQueries } from '../db/schema.ts';
import { ulid } from '../ids.ts';
import type { RunResult } from './protocol.ts';

/** Who sent a query: a contest team, or an account in practice. From the session, never a form. */
export type Asker = { contestId: string; teamId: string } | { accountId: string };

const askerWhere = (who: Asker) =>
	'accountId' in who
		? and(isNull(testboxQueries.contestId), eq(testboxQueries.accountId, who.accountId))
		: and(eq(testboxQueries.contestId, who.contestId), eq(testboxQueries.teamId, who.teamId));

export async function queryCount(db: Db, who: Asker, problemId: string): Promise<number> {
	const [r] = await db
		.select({ n: sql<number>`count(*)` })
		.from(testboxQueries)
		.where(and(askerWhere(who), eq(testboxQueries.problemId, problemId)));
	return Number(r?.n ?? 0);
}

/** How many queries are left under a cap, or null for no cap. */
export const queriesLeft = (cap: number | null, used: number) =>
	cap === null ? null : Math.max(0, cap - used);

/** Where a query's input or output lives in R2. */
export const queryKey = (id: string, which: 'input' | 'output') => `testbox/${id}/${which}`;
const keys = (id: string) => ({ input: queryKey(id, 'input'), output: queryKey(id, 'output') });

/** Saves a finished query. */
export async function logQuery(
	db: Db,
	files: Pick<R2Bucket, 'put'>,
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
	const k = keys(id);
	const text = { httpMetadata: { contentType: 'text/plain; charset=utf-8' } };
	await Promise.all([
		files.put(k.input, q.input, text),
		files.put(k.output, q.result.stdout, text)
	]);
	await db.insert(testboxQueries).values({
		id,
		contestId: 'contestId' in q.who ? q.who.contestId : null,
		teamId: 'teamId' in q.who ? q.who.teamId : null,
		accountId: 'accountId' in q.who ? q.who.accountId : null,
		problemId: q.problemId,
		version: q.version,
		inputBytes: new TextEncoder().encode(q.input).byteLength,
		outputBytes: q.result.stdoutBytes,
		verdict: q.result.verdict,
		timeMs: q.result.timeMs,
		contestTimeMs: q.contestTimeMs ?? null
	});
	return id;
}

/** How much of each input and output the query list shows. */
const PREVIEW_BYTES = 4096;

async function preview(files: Pick<R2Bucket, 'get'>, key: string, bytes: number) {
	// A range read on an empty object fails.
	if (bytes === 0) return '';
	const o = await files.get(key, { range: { offset: 0, length: PREVIEW_BYTES } });
	return o ? o.text() : '';
}

/** Recent queries, newest first, with the start of each input and output. */
export async function recentQueries(
	db: Db,
	files: Pick<R2Bucket, 'get'>,
	where: { who?: Asker; contestId?: string; problemId?: string },
	limit = 20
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
	return Promise.all(
		rows.map(async (r) => {
			const k = keys(r.id);
			const [input, output] = await Promise.all([
				preview(files, k.input, r.inputBytes),
				preview(files, k.output, r.outputBytes)
			]);
			return {
				id: r.id,
				teamId: r.teamId,
				problemId: r.problemId,
				createdAt: r.createdAt,
				contestTimeMs: r.contestTimeMs,
				verdict: r.verdict,
				timeMs: r.timeMs,
				input,
				inputCut: r.inputBytes > PREVIEW_BYTES,
				output,
				outputCut: r.outputBytes > PREVIEW_BYTES
			};
		})
	);
}
