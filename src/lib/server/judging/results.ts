/**
 * Turning queued jobs into judge requests, and judge results into rows. Used by the ContestRoom
 * and JudgeSlot Durable Objects. Every write that finishes a job checks the job's lease token, so
 * a slot that lost its lease (it crashed, or the room restarted and handed the job out again) can't
 * overwrite a newer result.
 */
import { and, asc, eq, inArray, isNull, ne, sql } from 'drizzle-orm';
import type { BatchItem } from 'drizzle-orm/batch';
import type { Db } from '../db/index.ts';
import {
	contests,
	languages,
	problemTests,
	problemVersions,
	rejudgeItems,
	rejudges,
	submissions,
	testResults,
	verdictChanges
} from '../db/schema.ts';
import { ulid } from '../ids.ts';
import {
	effectiveLimits,
	resolveSettings,
	SYSTEM_DEFAULTS,
	type Settings
} from '../../settings.ts';
import { agentProgram, judgingPrograms, programLanguages } from './programs.ts';
import {
	KEEP_OUTPUT_BYTES,
	type Chunk,
	type JudgeRequest,
	type JudgeResponse
} from './protocol.ts';
import { jobKey, PRIORITY, type Job, type Lease } from './queue.ts';
import type { RunJob } from './runs.ts';
import { decidePublish, MAX_ATTEMPTS, PRACTICE_ROOM, publishAfterRejudge } from './rules.ts';
import type { TestRunSpec } from './testruns.ts';

export type Handout = {
	key: string;
	token: string;
	submissionId: string;
	rejudgeId: string | null;
	/** For a staff test run, everything needed to judge it, since it has no row in D1. */
	test?: TestRunSpec;
	/** An unrecorded run (runs.ts), which has no row in D1. */
	run?: RunJob;
};

type Submission = typeof submissions.$inferSelect;

/** The submission, the problem version to judge against, and the settings in effect. */
async function loadContext(db: Db, submissionId: string, version: number | null) {
	const [sub] = await db.select().from(submissions).where(eq(submissions.id, submissionId));
	if (!sub) return null;
	const v = version ?? sub.version;
	const [[versionRow], contestRows] = await Promise.all([
		db
			.select()
			.from(problemVersions)
			.where(and(eq(problemVersions.problemId, sub.problemId), eq(problemVersions.version, v))),
		sub.contestId
			? db
					.select({ settings: contests.settings })
					.from(contests)
					.where(eq(contests.id, sub.contestId))
			: Promise.resolve([])
	]);
	if (!versionRow) return null;
	const settings = resolveSettings(
		SYSTEM_DEFAULTS,
		contestRows[0]?.settings ?? null,
		versionRow.settings
	);
	return { sub, version: v, versionRow, settings };
}

async function itemVersion(db: Db, h: Handout): Promise<number | null> {
	if (!h.rejudgeId) return null;
	const [item] = await db
		.select({ version: rejudgeItems.version })
		.from(rejudgeItems)
		.where(
			and(eq(rejudgeItems.rejudgeId, h.rejudgeId), eq(rejudgeItems.submissionId, h.submissionId))
		);
	return item?.version ?? null;
}

/**
 * Everything the agent needs for a job, and the blob hashes it must have. Returns an error
 * message when the job can't be judged at all, which becomes a Judging Error.
 */
export async function buildRequest(
	db: Db,
	h: Handout,
	getText: (hash: string) => Promise<string | null>
): Promise<Built | { error: string }> {
	if (h.test) {
		const t = h.test;
		const [versionRow] = await db
			.select()
			.from(problemVersions)
			.where(
				and(eq(problemVersions.problemId, t.problemId), eq(problemVersions.version, t.version))
			);
		if (!versionRow) return { error: 'That problem version is missing.' };
		// A test run has no contest, so it uses the problem's own settings.
		const settings = resolveSettings(SYSTEM_DEFAULTS, null, versionRow.settings);
		return requestFor(db, {
			problemId: t.problemId,
			version: t.version,
			versionRow,
			settings,
			languageId: t.languageId,
			source: t.source
		});
	}
	const ctx = await loadContext(db, h.submissionId, await itemVersion(db, h));
	if (!ctx) return { error: 'The submission or its problem version is missing.' };
	const source = await getText(ctx.sub.sourceHash);
	if (source === null) return { error: 'The source file is missing from storage.' };
	const built = await requestFor(db, {
		problemId: ctx.sub.problemId,
		version: ctx.version,
		versionRow: ctx.versionRow,
		settings: ctx.settings,
		languageId: ctx.sub.languageId,
		source
	});
	return 'error' in built ? built : { ...built, teamId: ctx.sub.teamId };
}

/**
 * A judge request with what the slot needs besides: every file it reads, each test's input size
 * for the progress bar, and the team to send progress to (null outside contests).
 */
export type Built = {
	request: JudgeRequest;
	files: string[];
	inputSizes: number[];
	teamId: string | null;
};

/** The judge request for some source against a problem version. Shared by every kind of job. */
async function requestFor(
	db: Db,
	j: {
		problemId: string;
		version: number;
		versionRow: typeof problemVersions.$inferSelect;
		settings: Settings;
		languageId: string;
		source: string;
	}
): Promise<Built | { error: string }> {
	const { versionRow, settings, source } = j;
	const programs = judgingPrograms(versionRow.kind, versionRow.programs);
	if (versionRow.kind === 'interactive' && !programs.interactor) {
		return { error: 'This interactive problem has no interactor.' };
	}

	const langIds = [j.languageId, ...programLanguages(programs)];
	const [langs, tests] = await Promise.all([
		db.select().from(languages).where(inArray(languages.id, langIds)),
		db
			.select()
			.from(problemTests)
			.where(and(eq(problemTests.problemId, j.problemId), eq(problemTests.version, j.version)))
			.orderBy(asc(problemTests.ord))
	]);
	const lang = langs.find((l) => l.id === j.languageId);
	if (!lang) return { error: `Language ${j.languageId} is missing.` };
	if (!tests.length) return { error: 'The problem has no tests.' };

	const limits = effectiveLimits(settings, lang);
	const request: JudgeRequest = {
		kind: versionRow.kind,
		submission: {
			sourceName: lang.sourceName,
			source,
			compileCmd: lang.compileCmd,
			runCmd: lang.runCmd,
			maxProcesses: lang.maxProcesses
		},
		limits: {
			timeMs: limits.timeLimitMs,
			timeMode: settings.timeLimitMode,
			memoryMb: limits.memoryLimitMb,
			baseMemoryMb: settings.memoryLimitMb,
			outputKb: settings.outputLimitKb
		},
		comparison: { ...settings.comparison },
		tests: tests.map((t) => ({ ord: t.ord, inputHash: t.inputHash, answerHash: t.answerHash })),
		keepOutputBytes: KEEP_OUTPUT_BYTES
	};
	const files = tests.flatMap((t) => [t.inputHash, t.answerHash]);
	for (const role of ['checker', 'interactor'] as const) {
		const ref = programs[role as keyof typeof programs];
		if (!ref) continue;
		const p = agentProgram(ref, langs, role);
		if ('error' in p) return p;
		request[role] = p.program;
		files.push(...p.files);
	}
	return {
		request,
		files: [...new Set(files)],
		inputSizes: tests.map((t) => t.inputSize),
		teamId: null
	};
}

/** A result with no tests run, for jobs that couldn't be judged. */
export const judgingError = (message: string): JudgeResponse => ({
	verdict: 'JE',
	compile: { ok: true, output: '', timeMs: 0 },
	tests: [],
	timeMs: 0,
	memoryKb: 0,
	forceHold: false,
	judgeMessage: message
});

export type Stored = {
	verdict: string;
	forceHold: boolean;
	timeMs: number;
	memoryKb: number;
	compileOutput: string | null;
	judgeMessage: string | null;
	tests: Omit<typeof testResults.$inferInsert, 'submissionId'>[];
};

/** What R2 holds under a failing interactive test's output key. */
export type StoredTranscript = { transcript: Chunk[]; truncated: boolean };

/** Saves failing tests' output to R2 and shapes the result for D1. */
export async function storeResult(
	files: Pick<R2Bucket, 'put'>,
	prefix: string,
	r: JudgeResponse
): Promise<Stored> {
	const tests = await Promise.all(
		r.tests.map(async (t) => {
			let outputKey: string | null = null;
			if (t.verdict !== 'AC' && t.transcript?.length) {
				// Interactive problems keep the exchange instead of the output (PLAN.md section 7.1).
				outputKey = `${prefix}/${t.ord}`;
				const body: StoredTranscript = {
					transcript: t.transcript,
					truncated: !!t.transcriptTruncated
				};
				await files.put(outputKey, JSON.stringify(body), {
					httpMetadata: { contentType: 'application/json' }
				});
			} else if (t.verdict !== 'AC' && t.output !== undefined && t.output !== '') {
				outputKey = `${prefix}/${t.ord}`;
				await files.put(outputKey, t.output, {
					httpMetadata: { contentType: 'text/plain; charset=utf-8' }
				});
			}
			return {
				ord: t.ord,
				verdict: t.verdict,
				timeMs: t.timeMs,
				wallMs: t.wallMs,
				memoryKb: t.memoryKb,
				exitCode: t.exitCode,
				signal: t.signal,
				slowerTimeMs: t.slowerTimeMs ?? null,
				skipped: !!t.skipped,
				message: t.message?.slice(0, 2000) || null,
				stderr: t.stderr?.slice(0, 8192) || null,
				outputKey,
				outputBytes: t.outputBytes,
				outputTruncated: !!t.outputTruncated
			};
		})
	);
	return {
		verdict: r.verdict,
		forceHold: r.forceHold,
		timeMs: r.timeMs,
		memoryKb: r.memoryKb,
		compileOutput: r.compile.output ? r.compile.output.slice(0, 64 * 1024) : null,
		judgeMessage: r.judgeMessage?.slice(0, 4000) ?? null,
		tests
	};
}

type By = { accountId?: string | null; loginId?: string | null };

/**
 * Writes a result onto a submission: its verdict, its tests, and an audit row for contest
 * submissions. `guard` is the lease token for fresh judging, or null for an applied rejudge.
 */
async function writeResult(
	db: Db,
	sub: Submission,
	s: Stored,
	o: {
		published: boolean;
		version: number;
		guard: string | null;
		reason: 'judged' | 'rejudge';
		rejudgeId?: string | null;
		by?: By;
		now: number;
	}
): Promise<boolean> {
	const update = await db
		.update(submissions)
		.set({
			state: 'done',
			verdict: s.verdict,
			published: o.published,
			version: o.version,
			timeMs: s.timeMs,
			memoryKb: s.memoryKb,
			compileOutput: s.compileOutput,
			judgeMessage: s.judgeMessage,
			leaseToken: null,
			leaseExpiresAt: null,
			judgedAt: o.now,
			rowVersion: sql`${submissions.rowVersion} + 1`
		})
		.where(
			and(
				eq(submissions.id, sub.id),
				o.guard === null ? undefined : eq(submissions.leaseToken, o.guard)
			)
		)
		.run();
	if (!update.meta.changes) return false;

	const changed = sub.verdict !== s.verdict || sub.published !== o.published;
	const writes: BatchItem<'sqlite'>[] = [
		db.delete(testResults).where(eq(testResults.submissionId, sub.id)),
		...s.tests.map((t) => db.insert(testResults).values({ ...t, submissionId: sub.id }))
	];
	if (sub.contestId && (o.reason === 'judged' || changed)) {
		writes.push(
			db.insert(verdictChanges).values({
				id: ulid(o.now),
				submissionId: sub.id,
				contestId: sub.contestId,
				fromVerdict: sub.verdict,
				toVerdict: s.verdict,
				fromPublished: sub.verdict === null ? null : sub.published,
				toPublished: o.published,
				reason: o.reason,
				byAccountId: o.by?.accountId ?? null,
				byLoginId: o.by?.loginId ?? null,
				rejudgeId: o.rejudgeId ?? null,
				at: o.now
			})
		);
	}
	await db.batch(writes as [BatchItem<'sqlite'>, ...BatchItem<'sqlite'>[]]);
	return true;
}

/** Finishes a fresh submission. False if the lease moved on. */
export async function finishSubmission(
	db: Db,
	files: Pick<R2Bucket, 'put'>,
	h: Handout,
	r: JudgeResponse,
	now = Date.now()
): Promise<boolean> {
	const ctx = await loadContext(db, h.submissionId, null);
	if (!ctx || ctx.sub.leaseToken !== h.token) return false;
	const stored = await storeResult(files, `outputs/${h.submissionId}/${h.token}`, r);
	const published = decidePublish({
		verdict: r.verdict,
		forceHold: r.forceHold,
		practice: ctx.sub.contestId === null,
		publish: ctx.settings.publish
	});
	return writeResult(db, ctx.sub, stored, {
		published,
		version: ctx.sub.version,
		guard: h.token,
		reason: 'judged',
		now
	});
}

/**
 * Records a rejudge item's result. Without preview it's applied at once. Marks the rejudge ready
 * or applied when its last item is in. False if the lease moved on.
 */
export async function finishRejudgeItem(
	db: Db,
	files: Pick<R2Bucket, 'put'>,
	h: Handout,
	r: JudgeResponse,
	now = Date.now()
): Promise<boolean> {
	if (!h.rejudgeId) return false;
	const stored = await storeResult(files, `outputs/${h.submissionId}/${h.token}`, r);
	const itemWhere = and(
		eq(rejudgeItems.rejudgeId, h.rejudgeId),
		eq(rejudgeItems.submissionId, h.submissionId)
	);
	const update = await db
		.update(rejudgeItems)
		.set({
			state: 'done',
			newVerdict: r.verdict,
			result: stored,
			leaseToken: null,
			leaseExpiresAt: null
		})
		.where(and(itemWhere, eq(rejudgeItems.leaseToken, h.token)))
		.run();
	if (!update.meta.changes) return false;
	const [rj] = await db
		.update(rejudges)
		.set({ done: sql`${rejudges.done} + 1` })
		.where(eq(rejudges.id, h.rejudgeId))
		.returning();
	if (rj && !rj.preview) await applyRejudgeItem(db, rj.id, h.submissionId, now);
	if (rj && rj.done >= rj.total && rj.state === 'running') {
		await db
			.update(rejudges)
			.set({ state: rj.preview ? 'ready' : 'applied', finishedAt: now })
			.where(and(eq(rejudges.id, rj.id), eq(rejudges.state, 'running')));
	}
	return true;
}

/** Copies a judged rejudge item onto its submission. */
export async function applyRejudgeItem(
	db: Db,
	rejudgeId: string,
	submissionId: string,
	now = Date.now()
): Promise<boolean> {
	const [item] = await db
		.select()
		.from(rejudgeItems)
		.where(
			and(
				eq(rejudgeItems.rejudgeId, rejudgeId),
				eq(rejudgeItems.submissionId, submissionId),
				isNull(rejudgeItems.appliedAt),
				eq(rejudgeItems.state, 'done')
			)
		);
	if (!item?.result) return false;
	const ctx = await loadContext(db, submissionId, item.version);
	if (!ctx) return false;
	const stored = item.result as Stored;
	const published = publishAfterRejudge(ctx.sub, {
		verdict: stored.verdict,
		forceHold: stored.forceHold,
		practice: ctx.sub.contestId === null,
		publish: ctx.settings.publish
	});
	const ok = await writeResult(db, ctx.sub, stored, {
		published,
		version: item.version,
		guard: null,
		reason: 'rejudge',
		rejudgeId,
		now
	});
	if (ok) {
		await db
			.update(rejudgeItems)
			.set({ appliedAt: now })
			.where(
				and(eq(rejudgeItems.rejudgeId, rejudgeId), eq(rejudgeItems.submissionId, submissionId))
			);
	}
	return ok;
}

/** Records that a slot took a job. False if it's already finished. */
export async function markTaken(db: Db, job: Job, token: string, expiresAt: number) {
	const set = { state: 'judging' as const, leaseToken: token, leaseExpiresAt: expiresAt };
	if (job.rejudgeId) {
		const r = await db
			.update(rejudgeItems)
			.set({ ...set, attempts: job.attempts })
			.where(
				and(
					eq(rejudgeItems.rejudgeId, job.rejudgeId),
					eq(rejudgeItems.submissionId, job.submissionId),
					ne(rejudgeItems.state, 'done')
				)
			)
			.run();
		return r.meta.changes > 0;
	}
	const r = await db
		.update(submissions)
		.set({ ...set, attempts: job.attempts })
		.where(and(eq(submissions.id, job.submissionId), ne(submissions.state, 'done')))
		.run();
	return r.meta.changes > 0;
}

/** Puts a job back in the queue in D1, after a slot gave it back. */
export async function markQueued(db: Db, job: Job) {
	const set = { state: 'queued' as const, leaseToken: null, leaseExpiresAt: null };
	if (job.rejudgeId) {
		await db
			.update(rejudgeItems)
			.set({ ...set, attempts: job.attempts })
			.where(
				and(
					eq(rejudgeItems.rejudgeId, job.rejudgeId),
					eq(rejudgeItems.submissionId, job.submissionId),
					ne(rejudgeItems.state, 'done')
				)
			);
		return;
	}
	await db
		.update(submissions)
		.set({ ...set, attempts: job.attempts })
		.where(and(eq(submissions.id, job.submissionId), ne(submissions.state, 'done')));
}

/** Whether a job has used up its tries and should become a Judging Error instead. */
export const outOfAttempts = (job: Job) => job.attempts >= MAX_ATTEMPTS;

/**
 * The queue for a room, rebuilt from D1. Jobs a slot was holding keep their leases, so a slot
 * that's still judging can finish.
 */
export async function loadQueue(db: Db, room: string): Promise<{ job: Job; lease?: Lease }[]> {
	const practice = room === PRACTICE_ROOM;
	const subs = await db
		.select({
			id: submissions.id,
			createdAt: submissions.createdAt,
			attempts: submissions.attempts,
			leaseToken: submissions.leaseToken,
			leaseExpiresAt: submissions.leaseExpiresAt
		})
		.from(submissions)
		.where(
			and(
				practice ? isNull(submissions.contestId) : eq(submissions.contestId, room),
				ne(submissions.state, 'done')
			)
		)
		.orderBy(asc(submissions.createdAt));
	const out: { job: Job; lease?: Lease }[] = subs.map((s) => ({
		job: {
			key: jobKey(s.id),
			lane: practice ? 'box' : 'judge',
			priority: PRIORITY.submission,
			at: s.createdAt,
			submissionId: s.id,
			rejudgeId: null,
			attempts: s.attempts
		},
		lease:
			s.leaseToken && s.leaseExpiresAt
				? { token: s.leaseToken, slot: '', expiresAt: s.leaseExpiresAt }
				: undefined
	}));
	if (practice) return out;
	const items = await db
		.select({
			rejudgeId: rejudgeItems.rejudgeId,
			submissionId: rejudgeItems.submissionId,
			attempts: rejudgeItems.attempts,
			leaseToken: rejudgeItems.leaseToken,
			leaseExpiresAt: rejudgeItems.leaseExpiresAt,
			createdAt: rejudges.createdAt
		})
		.from(rejudgeItems)
		.innerJoin(rejudges, eq(rejudges.id, rejudgeItems.rejudgeId))
		.where(
			and(
				eq(rejudges.contestId, room),
				eq(rejudges.state, 'running'),
				ne(rejudgeItems.state, 'done')
			)
		);
	for (const i of items) {
		out.push({
			job: {
				key: jobKey(i.submissionId, i.rejudgeId),
				lane: 'judge',
				priority: PRIORITY.rejudge,
				at: i.createdAt,
				submissionId: i.submissionId,
				rejudgeId: i.rejudgeId,
				attempts: i.attempts
			},
			lease:
				i.leaseToken && i.leaseExpiresAt
					? { token: i.leaseToken, slot: '', expiresAt: i.leaseExpiresAt }
					: undefined
		});
	}
	return out;
}
