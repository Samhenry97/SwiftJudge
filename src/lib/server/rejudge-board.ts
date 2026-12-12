/**
 * What a previewed rejudge would do to the judge board (PLAN.md section 4.6): each team whose
 * place, solves or penalty would move, before the admin applies it.
 */
import { and, eq, inArray, isNotNull } from 'drizzle-orm';
import type { Db } from './db/index.ts';
import { problemTests, rejudgeItems, submissions } from './db/schema.ts';
import { buildBoards, type VerdictOverrides } from './board.ts';
import type { Stored } from './judging/results.ts';
import type { Board } from '../board.ts';

export type BoardMove = {
	teamId: string;
	name: string;
	unofficial: boolean;
	rank: [number, number];
	/** Problems solved, or points when problems have their own. */
	score: [number, number];
	penalty: [number, number];
};

/** Teams whose row differs between two boards, best new place first. */
export function boardDiff(before: Board, after: Board): BoardMove[] {
	const old = new Map(before.rows.map((r) => [r.teamId, r]));
	const out: BoardMove[] = [];
	for (const r of after.rows) {
		const b = old.get(r.teamId);
		if (!b) continue;
		if (b.rank === r.rank && b.score === r.score && b.penalty === r.penalty) continue;
		out.push({
			teamId: r.teamId,
			name: r.name,
			unofficial: r.unofficial,
			rank: [b.rank, r.rank],
			score: [b.score, r.score],
			penalty: [b.penalty, r.penalty]
		});
	}
	return out;
}

/** The new results in a finished preview, as overrides for `buildBoards`. */
async function overridesFor(db: Db, rejudgeId: string): Promise<VerdictOverrides> {
	const items = await db
		.select({
			submissionId: rejudgeItems.submissionId,
			version: rejudgeItems.version,
			verdict: rejudgeItems.newVerdict,
			result: rejudgeItems.result,
			problemId: submissions.problemId
		})
		.from(rejudgeItems)
		.innerJoin(submissions, eq(submissions.id, rejudgeItems.submissionId))
		.where(and(eq(rejudgeItems.rejudgeId, rejudgeId), isNotNull(rejudgeItems.newVerdict)));
	const problemIds = [...new Set(items.map((i) => i.problemId))];
	const samples = problemIds.length
		? await db
				.select({
					problemId: problemTests.problemId,
					version: problemTests.version,
					ord: problemTests.ord
				})
				.from(problemTests)
				.where(and(inArray(problemTests.problemId, problemIds), eq(problemTests.isSample, true)))
		: [];
	const sampleOrds = new Map<string, number[]>();
	for (const s of samples) {
		const k = `${s.problemId}/${s.version}`;
		sampleOrds.set(k, [...(sampleOrds.get(k) ?? []), s.ord]);
	}
	const out: VerdictOverrides = new Map();
	for (const i of items) {
		const tests = (i.result as Stored | null)?.tests ?? [];
		const ords = sampleOrds.get(`${i.problemId}/${i.version}`) ?? [];
		const passed =
			ords.length > 0 && ords.every((o) => tests.some((t) => t.ord === o && t.verdict === 'AC'));
		out.set(i.submissionId, { verdict: i.verdict, samplesPassed: passed });
	}
	return out;
}

/** How a finished preview would move the judge board. Empty if nothing would change. */
export async function rejudgeBoardChanges(
	db: Db,
	contestId: string,
	rejudgeId: string
): Promise<BoardMove[]> {
	const overrides = await overridesFor(db, rejudgeId);
	if (!overrides.size) return [];
	const [before, after] = await Promise.all([
		// An empty map, so this read never hands out aliases: only the room does that.
		buildBoards(db, contestId, new Map()),
		buildBoards(db, contestId, overrides)
	]);
	if (!before || !after) return [];
	return boardDiff(before.judge, after.judge);
}
