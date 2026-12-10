/**
 * The judge's side (PLAN.md section 4.6): claims, confirming and overriding verdicts, and rejudges.
 *
 * Claims and overrides are single conditional UPDATEs in D1, so two judges can never both win:
 * D1 runs one write at a time, and the loser's WHERE clause no longer matches.
 */
import { and, asc, desc, eq, inArray, isNull, lte, notInArray, or, sql } from 'drizzle-orm';
import type { BatchItem } from 'drizzle-orm/batch';
import type { Db } from '../db/index.ts';
import {
	contestProblems,
	rejudgeItems,
	rejudges,
	submissions,
	verdictChanges,
	type RejudgeScope
} from '../db/schema.ts';
import { activityRow } from '../activity.ts';
import { ulid } from '../ids.ts';
import type { Viewer } from '../session.ts';
import { isVerdict } from '../../verdicts.ts';
import { applyRejudgeItem } from './results.ts';
import { freezeVersion } from './submit.ts';
import { CLAIM_MS } from './rules.ts';

export type Actor = { id: string; name: string; accountId: string | null; loginId: string | null };

export function actorOf(v: Viewer): Actor {
	return v.kind === 'account'
		? { id: v.account.id, name: v.account.username, accountId: v.account.id, loginId: null }
		: { id: v.login.id, name: v.login.username, accountId: null, loginId: v.login.id };
}

type Result = { ok: true } | { ok: false; error: string };

/** Claims a submission for review. Someone else's live claim blocks it unless `takeOver`. */
export async function claim(
	db: Db,
	contestId: string,
	submissionId: string,
	actor: Actor,
	opts: { takeOver?: boolean; now?: number } = {}
): Promise<Result> {
	const now = opts.now ?? Date.now();
	const free = or(
		isNull(submissions.claimedBy),
		lte(submissions.claimExpiresAt, now),
		eq(submissions.claimedBy, actor.id)
	);
	const r = await db
		.update(submissions)
		.set({ claimedBy: actor.id, claimedByName: actor.name, claimExpiresAt: now + CLAIM_MS })
		.where(
			and(
				eq(submissions.id, submissionId),
				eq(submissions.contestId, contestId),
				opts.takeOver ? undefined : free
			)
		)
		.run();
	if (r.meta.changes) return { ok: true };
	const [s] = await db
		.select({ name: submissions.claimedByName })
		.from(submissions)
		.where(and(eq(submissions.id, submissionId), eq(submissions.contestId, contestId)));
	if (!s) return { ok: false, error: 'No submission here.' };
	return { ok: false, error: `${s.name ?? 'Another judge'} is reviewing this one.` };
}

/** Keeps your own claim alive while you look at the submission. */
export async function touchClaim(
	db: Db,
	submissionId: string,
	actor: Actor,
	now = Date.now()
): Promise<void> {
	await db
		.update(submissions)
		.set({ claimExpiresAt: now + CLAIM_MS })
		.where(
			and(
				eq(submissions.id, submissionId),
				eq(submissions.claimedBy, actor.id),
				sql`${submissions.claimExpiresAt} > ${now}`
			)
		);
}

export async function release(db: Db, contestId: string, submissionId: string, actor: Actor) {
	await db
		.update(submissions)
		.set({ claimedBy: null, claimedByName: null, claimExpiresAt: null })
		.where(
			and(
				eq(submissions.id, submissionId),
				eq(submissions.contestId, contestId),
				eq(submissions.claimedBy, actor.id)
			)
		);
}

/**
 * Publishes a verdict: the same one confirms a held submission, a different one overrides it.
 * Refused if the submission changed since the judge loaded it (`rowVersion`), or if another
 * judge holds a live claim.
 */
export async function decide(
	db: Db,
	viewer: Viewer,
	contestId: string,
	submissionId: string,
	input: { verdict: string; note: string; rowVersion: number },
	now = Date.now()
): Promise<Result> {
	if (!isVerdict(input.verdict)) return { ok: false, error: 'Pick a verdict.' };
	const actor = actorOf(viewer);
	const [sub] = await db
		.select()
		.from(submissions)
		.where(and(eq(submissions.id, submissionId), eq(submissions.contestId, contestId)));
	if (!sub) return { ok: false, error: 'No submission here.' };
	if (sub.state !== 'done') return { ok: false, error: "It's still being judged." };
	if (sub.claimedBy && sub.claimedBy !== actor.id && (sub.claimExpiresAt ?? 0) > now) {
		return {
			ok: false,
			error: `${sub.claimedByName ?? 'Another judge'} is reviewing this one. Take it over first.`
		};
	}
	const note = input.note.trim().slice(0, 2000) || null;
	if (sub.verdict === input.verdict && sub.published && sub.note === note) return { ok: true };

	const r = await db
		.update(submissions)
		.set({
			verdict: input.verdict,
			published: true,
			note,
			claimedBy: null,
			claimedByName: null,
			claimExpiresAt: null,
			rowVersion: sql`${submissions.rowVersion} + 1`
		})
		.where(and(eq(submissions.id, sub.id), eq(submissions.rowVersion, input.rowVersion)))
		.run();
	if (!r.meta.changes) return { ok: false, error: 'Changed by another judge, reload.' };

	const reason = sub.verdict === input.verdict ? 'confirm' : 'override';
	await db.batch([
		db.insert(verdictChanges).values({
			id: ulid(now),
			submissionId: sub.id,
			contestId,
			fromVerdict: sub.verdict,
			toVerdict: input.verdict,
			fromPublished: sub.published,
			toPublished: true,
			reason,
			byAccountId: actor.accountId,
			byLoginId: actor.loginId,
			note,
			at: now
		}),
		activityRow(db, viewer, {
			contestId,
			action: reason === 'confirm' ? 'verdict.confirmed' : 'verdict.overridden',
			target: sub.id,
			details: { from: sub.verdict, to: input.verdict }
		})
	]);
	return { ok: true };
}

/**
 * Starts a rejudge. Each submission is judged again against the problem version the contest pins
 * now, so moving a contest to a new version and rejudging picks up the edit. Submissions still
 * queued, or already in a running rejudge, are left out.
 */
export async function createRejudge(
	db: Db,
	viewer: Viewer,
	input: {
		contestId: string;
		scope: RejudgeScope;
		submissionId?: string;
		problemId?: string;
		preview: boolean;
	},
	now = Date.now()
): Promise<{ ok: true; id: string; total: number } | { ok: false; error: string }> {
	const actor = actorOf(viewer);
	const busy = db
		.select({ id: rejudgeItems.submissionId })
		.from(rejudgeItems)
		.innerJoin(rejudges, eq(rejudges.id, rejudgeItems.rejudgeId))
		.where(and(eq(rejudges.contestId, input.contestId), eq(rejudges.state, 'running')));
	const scopeWhere =
		input.scope === 'submission'
			? eq(submissions.id, input.submissionId ?? '')
			: input.scope === 'problem'
				? eq(submissions.problemId, input.problemId ?? '')
				: undefined;
	const [targets, pins] = await Promise.all([
		db
			.select({
				id: submissions.id,
				problemId: submissions.problemId,
				verdict: submissions.verdict
			})
			.from(submissions)
			.where(
				and(
					eq(submissions.contestId, input.contestId),
					eq(submissions.state, 'done'),
					scopeWhere,
					notInArray(submissions.id, busy)
				)
			)
			.orderBy(asc(submissions.createdAt)),
		db
			.select({ problemId: contestProblems.problemId, version: contestProblems.version })
			.from(contestProblems)
			.where(eq(contestProblems.contestId, input.contestId))
	]);
	const pinned = new Map(pins.map((p) => [p.problemId, p.version]));
	const items = targets.filter((t) => pinned.has(t.problemId));
	if (!items.length) {
		return {
			ok: false,
			error:
				input.scope === 'submission'
					? "That submission can't be rejudged right now. It may still be judging."
					: 'Nothing to rejudge.'
		};
	}

	const id = ulid(now);
	const writes: BatchItem<'sqlite'>[] = [
		db.insert(rejudges).values({
			id,
			contestId: input.contestId,
			scope: input.scope,
			problemId: input.scope === 'problem' ? (input.problemId ?? null) : null,
			submissionId: input.scope === 'submission' ? (input.submissionId ?? null) : null,
			preview: input.preview,
			total: items.length,
			createdBy: actor.id,
			createdByName: actor.name,
			createdAt: now
		}),
		activityRow(db, viewer, {
			contestId: input.contestId,
			action: 'rejudge.started',
			target: input.scope === 'submission' ? (input.submissionId ?? null) : input.scope,
			details: { count: items.length, preview: input.preview }
		})
	];
	// D1 allows 100 bound values per statement, and each item uses 4.
	for (let i = 0; i < items.length; i += 20) {
		writes.push(
			db.insert(rejudgeItems).values(
				items.slice(i, i + 20).map((t) => ({
					rejudgeId: id,
					submissionId: t.id,
					version: pinned.get(t.problemId)!,
					oldVerdict: t.verdict
				}))
			)
		);
	}
	for (const problemId of new Set(items.map((t) => t.problemId))) {
		writes.push(freezeVersion(db, problemId, pinned.get(problemId)!, now));
	}
	await db.batch(writes as [BatchItem<'sqlite'>, ...BatchItem<'sqlite'>[]]);
	return { ok: true, id, total: items.length };
}

/** Applies a finished preview rejudge. Only items not applied yet are written. */
export async function applyRejudge(
	db: Db,
	viewer: Viewer,
	contestId: string,
	rejudgeId: string,
	now = Date.now()
): Promise<Result> {
	const [rj] = await db
		.select()
		.from(rejudges)
		.where(and(eq(rejudges.id, rejudgeId), eq(rejudges.contestId, contestId)));
	if (!rj) return { ok: false, error: 'No rejudge here.' };
	if (rj.state !== 'ready') return { ok: false, error: 'That rejudge has nothing to apply.' };
	const claimed = await db
		.update(rejudges)
		.set({ state: 'applied' })
		.where(and(eq(rejudges.id, rj.id), eq(rejudges.state, 'ready')))
		.run();
	if (!claimed.meta.changes) return { ok: false, error: 'Someone else applied it already.' };
	const items = await db
		.select({ submissionId: rejudgeItems.submissionId })
		.from(rejudgeItems)
		.where(and(eq(rejudgeItems.rejudgeId, rj.id), isNull(rejudgeItems.appliedAt)));
	for (const i of items) await applyRejudgeItem(db, rj.id, i.submissionId, now);
	await activityRow(db, viewer, {
		contestId,
		action: 'rejudge.applied',
		target: rj.scope,
		details: { rejudgeId: rj.id }
	});
	return { ok: true };
}

export async function discardRejudge(
	db: Db,
	viewer: Viewer,
	contestId: string,
	rejudgeId: string,
	now = Date.now()
): Promise<Result> {
	const r = await db
		.update(rejudges)
		.set({ state: 'discarded', finishedAt: now })
		.where(
			and(
				eq(rejudges.id, rejudgeId),
				eq(rejudges.contestId, contestId),
				eq(rejudges.preview, true),
				inArray(rejudges.state, ['running', 'ready'])
			)
		)
		.run();
	if (!r.meta.changes) return { ok: false, error: 'That rejudge has nothing to discard.' };
	await activityRow(db, viewer, {
		contestId,
		action: 'rejudge.discarded',
		target: rejudgeId
	});
	return { ok: true };
}

/** Rejudges for the judge pages, newest first. */
export const listRejudges = (db: Db, contestId: string) =>
	db
		.select()
		.from(rejudges)
		.where(eq(rejudges.contestId, contestId))
		.orderBy(desc(rejudges.createdAt))
		.limit(20);
