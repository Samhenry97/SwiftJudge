/**
 * Creating official submissions. The team submit page arrives in step 8. Everything a team sends
 * is checked here against the database: the browser only says which problem, which language and
 * what source.
 */
import { and, eq, gt, isNull } from 'drizzle-orm';
import type { Db } from '../db/index.ts';
import {
	contestProblems,
	contests,
	languages,
	problems,
	problemVersions,
	submissions,
	teams
} from '../db/schema.ts';
import { formatSize } from '../../format.ts';
import { ulid } from '../ids.ts';
import { resolveSettings, SYSTEM_DEFAULTS, type Settings } from '../../settings.ts';
import { PRACTICE_ROOM, rateLimitWait } from './rules.ts';
import { clockState, contestTimeAt, countsForBoard } from '../../clock.ts';
import { clockOf } from '../clock.ts';

export type SubmitDeps = {
	/** Stores the source in R2 by hash. `putBlob` from blobs.ts in the app. */
	putBlob: (data: string) => Promise<{ hash: string; size: number }>;
	/** Tells the contest's room there's work. Failures are logged, not thrown: D1 is the record. */
	enqueue: (room: string, submissionId: string) => Promise<void>;
	now?: () => number;
};

export type SubmitResult =
	/** `cooldownS` is how long until this team can submit the problem again, 0 if they can now. */
	| { ok: true; id: string; afterContest: boolean; cooldownS: number }
	| { ok: false; error: string; retryAfterS?: number };

const fail = (error: string, retryAfterS?: number): SubmitResult => ({
	ok: false,
	error,
	retryAfterS
});

export function languageAvailable(
	lang: { id: string; enabled: boolean } | undefined,
	settings: Settings
): boolean {
	return !!lang && lang.enabled && !settings.disabledLanguages.includes(lang.id);
}

export function checkSource(source: string, settings: Settings): string | null {
	if (!source.trim()) return 'Your source file is empty.';
	const bytes = new TextEncoder().encode(source).byteLength;
	const maxKb = settings.rateLimits.sourceKb;
	if (bytes > maxKb * 1024) return `Source files can be at most ${formatSize(maxKb * 1024)}.`;
	return null;
}

const waitMessage = (s: number) =>
	`You can submit this problem again in ${s} second${s === 1 ? '' : 's'}.`;

/**
 * An official submission from a team. `teamId` must come from the session, never the form.
 */
export async function createSubmission(
	db: Db,
	deps: SubmitDeps,
	input: {
		contestId: string;
		teamId: string;
		problemId: string;
		languageId: string;
		source: string;
	}
): Promise<SubmitResult> {
	const now = deps.now?.() ?? Date.now();
	const [row] = await db
		.select({ contest: contests, team: teams, cp: contestProblems, version: problemVersions })
		.from(contests)
		.innerJoin(teams, and(eq(teams.contestId, contests.id), eq(teams.id, input.teamId)))
		.leftJoin(
			contestProblems,
			and(
				eq(contestProblems.contestId, contests.id),
				eq(contestProblems.problemId, input.problemId)
			)
		)
		.leftJoin(
			problemVersions,
			and(
				eq(problemVersions.problemId, contestProblems.problemId),
				eq(problemVersions.version, contestProblems.version)
			)
		)
		.where(eq(contests.id, input.contestId))
		.limit(1);
	if (!row) return fail('No contest or team here.');
	const { contest, team, cp, version } = row;
	if (contest.state === 'closed') return fail('This contest is closed.');
	if (!cp || !version) return fail("That problem isn't in this contest.");
	if (cp.divisions && !(team.divisionId && cp.divisions.includes(team.divisionId))) {
		return fail("That problem isn't in your division.");
	}

	const clock = await clockOf(db, contest);
	const phase = clockState(clock, now).phase;
	if (clock.startsAt === null ? contest.visibility === 'private' : phase === 'before') {
		return fail("The contest hasn't started yet.");
	}
	if (phase === 'paused') return fail('The contest is paused. Submit again once it resumes.');

	const settings = resolveSettings(SYSTEM_DEFAULTS, contest.settings, version.settings);
	const [lang] = await db
		.select({ id: languages.id, enabled: languages.enabled })
		.from(languages)
		.where(eq(languages.id, input.languageId))
		.limit(1);
	if (!languageAvailable(lang, settings)) return fail("That language isn't available here.");
	const sourceProblem = checkSource(input.source, settings);
	if (sourceProblem) return fail(sourceProblem);

	const rate = settings.rateLimits.submissions;
	const recent = await db
		.select({ at: submissions.createdAt })
		.from(submissions)
		.where(
			and(
				eq(submissions.teamId, team.id),
				eq(submissions.problemId, input.problemId),
				gt(submissions.createdAt, now - rate.seconds * 1000)
			)
		);
	const wait = rateLimitWait(
		recent.map((r) => r.at),
		rate,
		now
	);
	if (wait) return fail(waitMessage(wait), wait);

	const blob = await deps.putBlob(input.source);
	const id = ulid(now);
	const contestTimeMs = contestTimeAt(clock, now);
	const afterContest = !countsForBoard(clock, contestTimeMs, team.extensionMs);
	await db.batch([
		db.insert(submissions).values({
			id,
			contestId: contest.id,
			teamId: team.id,
			problemId: input.problemId,
			version: cp.version,
			languageId: input.languageId,
			sourceHash: blob.hash,
			sourceSize: blob.size,
			contestTimeMs,
			afterContest,
			createdAt: now
		}),
		freezeVersion(db, input.problemId, cp.version, now)
	]);
	await deps.enqueue(contest.id, id).catch((e) => console.error('enqueue failed', id, e));
	const cooldownS = rateLimitWait([...recent.map((r) => r.at), now], rate, now);
	return { ok: true, id, afterContest, cooldownS };
}

/**
 * A practice submission (PLAN.md section 6.2): an archived problem, judged in the box lane with
 * no contest. Step 9 adds the archive itself and hides problems from contests still running.
 */
export async function createPracticeSubmission(
	db: Db,
	deps: SubmitDeps,
	input: { accountId: string; problemId: string; languageId: string; source: string }
): Promise<SubmitResult> {
	const now = deps.now?.() ?? Date.now();
	const [row] = await db
		.select({ problem: problems, version: problemVersions })
		.from(problems)
		.innerJoin(
			problemVersions,
			and(
				eq(problemVersions.problemId, problems.id),
				eq(problemVersions.version, problems.archiveVersion)
			)
		)
		.where(and(eq(problems.id, input.problemId), eq(problems.visibility, 'archive')))
		.limit(1);
	if (!row) return fail("That problem isn't in the practice archive.");
	const settings = resolveSettings(SYSTEM_DEFAULTS, null, row.version.settings);
	const [lang] = await db
		.select({ id: languages.id, enabled: languages.enabled })
		.from(languages)
		.where(eq(languages.id, input.languageId))
		.limit(1);
	if (!languageAvailable(lang, settings)) return fail("That language isn't available here.");
	const sourceProblem = checkSource(input.source, settings);
	if (sourceProblem) return fail(sourceProblem);

	const rate = settings.rateLimits.submissions;
	const recent = await db
		.select({ at: submissions.createdAt })
		.from(submissions)
		.where(
			and(
				eq(submissions.accountId, input.accountId),
				eq(submissions.problemId, input.problemId),
				gt(submissions.createdAt, now - rate.seconds * 1000)
			)
		);
	const wait = rateLimitWait(
		recent.map((r) => r.at),
		rate,
		now
	);
	if (wait) return fail(waitMessage(wait), wait);

	const blob = await deps.putBlob(input.source);
	const id = ulid(now);
	const version = row.version.version;
	await db.batch([
		db.insert(submissions).values({
			id,
			accountId: input.accountId,
			problemId: input.problemId,
			version,
			languageId: input.languageId,
			sourceHash: blob.hash,
			sourceSize: blob.size,
			createdAt: now
		}),
		freezeVersion(db, input.problemId, version, now)
	]);
	await deps.enqueue(PRACTICE_ROOM, id).catch((e) => console.error('enqueue failed', id, e));
	const cooldownS = rateLimitWait([...recent.map((r) => r.at), now], rate, now);
	return { ok: true, id, afterContest: false, cooldownS };
}

/** Step 3's editor makes a new version instead of editing one that has been judged. */
export const freezeVersion = (db: Db, problemId: string, version: number, now: number) =>
	db
		.update(problemVersions)
		.set({ frozenAt: now })
		.where(
			and(
				eq(problemVersions.problemId, problemId),
				eq(problemVersions.version, version),
				isNull(problemVersions.frozenAt)
			)
		);
