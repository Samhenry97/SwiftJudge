/**
 * The team side of a contest (PLAN.md section 8): which problems a team sees, the problem page,
 * clarifications and announcements. The team always comes from the session, never a form.
 */
import { error, type RequestEvent } from '@sveltejs/kit';
import { and, desc, eq, gt, sql } from 'drizzle-orm';
import type { Db } from './db/index.ts';
import {
	announcements,
	clarifications,
	contestProblems,
	contestStaff,
	languages,
	problems,
	problemVersions,
	submissions,
	teams
} from './db/schema.ts';
import { loadContest, type Contest, type ContestAccess } from './auth.ts';
import { activityRow } from './activity.ts';
import { clockOf } from './clock.ts';
import { ulid } from './ids.ts';
import { getFiles, getProblemTags } from './problems.ts';
import { renderVersion } from './statement.ts';
import { listLanguages } from './languages.ts';
import { languageAvailable } from './judging/submit.ts';
import { rateLimitWait } from './judging/rules.ts';
import { KEPT, queriesLeft, queryCount, recentQueries } from './judging/testbox.ts';
import { loadSamples, type SolveTarget } from './practice.ts';
import type { Viewer } from './session.ts';
import { clockState, contestTimeAt, problemsOpen, type ClockInput, type Phase } from '../clock.ts';
import { asTeamSees } from '../board.ts';
import { effectiveLimits, resolveSettings, SYSTEM_DEFAULTS } from '../settings.ts';
import { MAX_RUN_INPUT_BYTES } from './judging/runs.ts';

export type Team = typeof teams.$inferSelect;

/** The longest question or answer we keep. */
export const MAX_CLARIFICATION = 4000;
export const MAX_ANNOUNCEMENT = 2000;

/** The viewer's team in a contest, from the session. */
export async function teamOf(db: Db, viewer: Viewer | null, contestId: string) {
	if (!viewer) return null;
	const [team] = await db
		.select()
		.from(teams)
		.where(
			and(
				eq(teams.contestId, contestId),
				viewer.kind === 'login'
					? eq(teams.contestLoginId, viewer.login.id)
					: eq(teams.accountId, viewer.account.id)
			)
		)
		.limit(1);
	return team ?? null;
}

export const isStaff = (access: ContestAccess) =>
	access.siteAdmin || access.canManage || access.role === 'judge';

export { problemsOpen };

/** Why a team can't send work right now, or null if it can. Covers submissions and runs. */
export function closedReason(
	contest: Pick<Contest, 'visibility' | 'state'>,
	clock: ClockInput,
	now: number
): string | null {
	if (contest.state === 'closed') return 'This contest is closed.';
	if (!problemsOpen(contest, clock, now)) return "The contest hasn't started yet.";
	if (clockState(clock, now).phase === 'paused') {
		return 'The contest is paused. Try again once it resumes.';
	}
	return null;
}

export type TeamContext = {
	contest: Contest;
	access: ContestAccess;
	team: Team | null;
	staff: boolean;
	clock: ClockInput;
	phase: Phase;
	/** Whether this viewer may read the problems now. */
	open: boolean;
};

/** The contest, the viewer's team and the clock, for every team page. */
export async function teamContext(event: RequestEvent, slug: string): Promise<TeamContext> {
	const { contest, access } = await loadContest(event, slug);
	const db = event.locals.db;
	const [team, clock] = await Promise.all([
		access.role === 'team' ? teamOf(db, event.locals.viewer, contest.id) : null,
		clockOf(db, contest)
	]);
	const now = Date.now();
	const staff = isStaff(access);
	return {
		contest,
		access,
		team,
		staff,
		clock,
		phase: clockState(clock, now).phase,
		// Open contests show their problems to anyone once they're out. Private ones only to teams.
		open: staff || ((!!team || contest.visibility === 'open') && problemsOpen(contest, clock, now))
	};
}

/** A team page that needs a team: the viewer's own, or a 403. */
export async function requireTeam(event: RequestEvent, slug: string) {
	const ctx = await teamContext(event, slug);
	if (!ctx.team) error(403, 'Only teams in this contest can do that.');
	return { ...ctx, team: ctx.team };
}

type ProblemRow = Awaited<ReturnType<typeof contestProblemRows>>[number];

const contestProblemRows = (db: Db, contestId: string) =>
	db
		.select({
			problem: problems,
			version: problemVersions,
			letter: contestProblems.letter,
			divisions: contestProblems.divisions
		})
		.from(contestProblems)
		.innerJoin(problems, eq(problems.id, contestProblems.problemId))
		.innerJoin(
			problemVersions,
			and(
				eq(problemVersions.problemId, contestProblems.problemId),
				eq(problemVersions.version, contestProblems.version)
			)
		)
		.where(eq(contestProblems.contestId, contestId))
		.orderBy(sql`length(${contestProblems.letter})`, contestProblems.letter);

/** Whether a team's division gets a problem. Staff see every problem. */
const inDivision = (row: { divisions: string[] | null }, team: Team | null) =>
	!team || !row.divisions || (!!team.divisionId && row.divisions.includes(team.divisionId));

/** The problems this viewer sees, in letter order. Empty until they're open. */
export async function visibleProblems(db: Db, ctx: TeamContext) {
	if (!ctx.open) return [];
	const rows = await contestProblemRows(db, ctx.contest.id);
	// The index counts every problem in the contest, so a letter keeps its colour across divisions.
	return rows
		.map((r, index) => ({ ...r, index }))
		.filter((r) => inDivision(r, ctx.staff ? null : ctx.team))
		.map((r) => ({
			id: r.problem.id,
			letter: r.letter,
			index: r.index,
			title: r.version.title,
			kind: r.version.kind
		}));
}

/** One problem by letter, if this viewer may see it now, with its settings in this contest. */
export async function contestProblem(
	db: Db,
	ctx: TeamContext,
	letter: string
): Promise<(SolveTarget & Pick<ProblemRow, 'letter'> & { index: number }) | null> {
	if (!ctx.open) return null;
	const rows = await contestProblemRows(db, ctx.contest.id);
	const index = rows.findIndex((r) => r.letter === letter);
	const row = rows[index];
	if (!row || !inDivision(row, ctx.staff ? null : ctx.team)) return null;
	return {
		problem: row.problem,
		version: row.version,
		letter: row.letter,
		index,
		settings: resolveSettings(SYSTEM_DEFAULTS, ctx.contest.settings, row.version.settings)
	};
}

export async function contestLanguages(db: Db, p: SolveTarget) {
	return (await listLanguages(db)).filter((l) => languageAvailable(l, p.settings));
}

/** Everything the contest problem page shows. Tags only when the contest shows them. */
export async function problemPage(db: Db, ctx: TeamContext, p: SolveTarget) {
	const { problem, version, settings } = p;
	const [problemFiles, samples, langs, tagRows, mine] = await Promise.all([
		getFiles(db, problem.id, version.version),
		loadSamples(db, p),
		contestLanguages(db, p),
		settings.showTags || ctx.staff ? getProblemTags(db, problem.id) : Promise.resolve([]),
		ctx.team
			? db
					.select({
						id: submissions.id,
						state: submissions.state,
						verdict: submissions.verdict,
						published: submissions.published,
						afterContest: submissions.afterContest,
						createdAt: submissions.createdAt,
						contestTimeMs: submissions.contestTimeMs,
						language: languages.name
					})
					.from(submissions)
					.innerJoin(languages, eq(languages.id, submissions.languageId))
					.where(and(eq(submissions.teamId, ctx.team.id), eq(submissions.problemId, problem.id)))
					.orderBy(desc(submissions.id))
					.limit(50)
			: null
	]);
	let testbox = null;
	if (version.kind === 'testbox' && ctx.team) {
		const who = { contestId: ctx.contest.id, teamId: ctx.team.id };
		const used = await queryCount(db, who, problem.id);
		testbox = {
			cap: settings.testbox.queryCap,
			left: queriesLeft(settings.testbox.queryCap, used),
			rate: settings.rateLimits.testboxQueries,
			inputKb: MAX_RUN_INPUT_BYTES / 1024,
			kept: KEPT,
			penaltyMinutes: settings.testbox.queryPenaltyMinutes,
			queries: await recentQueries(db, { who, problemId: problem.id })
		};
	}
	return {
		problem: { id: problem.id, title: version.title, kind: version.kind },
		statement: renderVersion(problem.slug, version.version, version.statementMd, problemFiles),
		attachments: problemFiles
			.filter((f) => f.kind === 'attachment')
			.map((f) => ({ name: f.name, size: f.size })),
		slug: problem.slug,
		version: version.version,
		samples,
		limits: {
			timeMs: settings.timeLimitMs,
			timeMode: settings.timeLimitMode,
			memoryMb: settings.memoryLimitMb,
			sourceKb: settings.rateLimits.sourceKb
		},
		languages: langs.map((l) => ({
			id: l.id,
			name: l.name,
			version: l.version,
			editorMode: l.editorMode,
			extensions: l.extensions,
			notes: l.notes,
			...effectiveLimits(settings, l)
		})),
		tags: tagRows.map((t) => t.name),
		// The team's own verdicts show during the freeze. Held ones look like they're judging.
		mine: mine?.map((s) => asTeamSees(s)) ?? [],
		testbox
	};
}

/** Contest time now, for test box queries. */
export const contestTimeNow = (clock: ClockInput) => contestTimeAt(clock, Date.now());

// -------------------------------------------------------------------------------------------
// Clarifications and announcements
// -------------------------------------------------------------------------------------------

/** A team asks a question. `problemId` must be one the team sees, which the caller checks. */
export async function askClarification(
	db: Db,
	ctx: TeamContext & { team: Team },
	input: { problemId: string | null; question: string },
	now = Date.now()
): Promise<{ ok: true } | { ok: false; error: string }> {
	const question = input.question.trim();
	if (ctx.contest.state === 'closed') return { ok: false, error: 'This contest is closed.' };
	if (!question) return { ok: false, error: 'Type a question first.' };
	if (question.length > MAX_CLARIFICATION) {
		return { ok: false, error: `Keep questions under ${MAX_CLARIFICATION} characters.` };
	}
	const settings = resolveSettings(SYSTEM_DEFAULTS, ctx.contest.settings, null);
	const rate = settings.rateLimits.clarifications;
	const recent = await db
		.select({ at: clarifications.createdAt })
		.from(clarifications)
		.where(
			and(
				eq(clarifications.teamId, ctx.team.id),
				gt(clarifications.createdAt, now - rate.seconds * 1000)
			)
		);
	const wait = rateLimitWait(
		recent.map((r) => r.at),
		rate,
		now
	);
	if (wait) {
		return {
			ok: false,
			error: `You can ask again in ${wait} second${wait === 1 ? '' : 's'}.`
		};
	}
	await db.insert(clarifications).values({
		id: ulid(now),
		contestId: ctx.contest.id,
		teamId: ctx.team.id,
		problemId: input.problemId,
		question,
		createdAt: now
	});
	return { ok: true };
}

/** Answers a judge can send with one click (PLAN.md section 8). */
export const CANNED_ANSWERS = [
	'Read the problem statement.',
	'No comment.',
	'Yes.',
	'No.',
	'The input is correct as given.'
] as const;

/** A judge answers, to the asking team or to everyone. Answering again replaces the answer. */
export async function answerClarification(
	db: Db,
	viewer: Viewer,
	contestId: string,
	input: { id: string; answer: string; public: boolean }
): Promise<string | null> {
	const answer = input.answer.trim();
	if (!answer) return 'Type an answer first.';
	if (answer.length > MAX_CLARIFICATION) {
		return `Keep answers under ${MAX_CLARIFICATION} characters.`;
	}
	const [c] = await db
		.select({ id: clarifications.id, question: clarifications.question })
		.from(clarifications)
		.where(and(eq(clarifications.id, input.id), eq(clarifications.contestId, contestId)))
		.limit(1);
	if (!c) return 'That question is gone.';
	await db.batch([
		db
			.update(clarifications)
			.set({
				answer,
				public: input.public,
				answeredAt: Date.now(),
				answeredByAccountId: viewer.kind === 'account' ? viewer.account.id : null,
				answeredByLoginId: viewer.kind === 'login' ? viewer.login.id : null
			})
			.where(eq(clarifications.id, c.id)),
		activityRow(db, viewer, {
			contestId,
			action: 'clarification.answered',
			target: c.question.slice(0, 80),
			details: { public: input.public }
		})
	]);
	return null;
}

export async function postAnnouncement(
	db: Db,
	viewer: Viewer,
	contestId: string,
	text: string
): Promise<string | null> {
	const body = text.trim();
	if (!body) return 'Type an announcement first.';
	if (body.length > MAX_ANNOUNCEMENT) {
		return `Keep announcements under ${MAX_ANNOUNCEMENT} characters.`;
	}
	await db.batch([
		db.insert(announcements).values({
			id: ulid(),
			contestId,
			body,
			byAccountId: viewer.kind === 'account' ? viewer.account.id : null,
			byLoginId: viewer.kind === 'login' ? viewer.login.id : null
		}),
		activityRow(db, viewer, {
			contestId,
			action: 'announcement.posted',
			target: body.slice(0, 80)
		})
	]);
	return null;
}

export async function deleteAnnouncement(
	db: Db,
	viewer: Viewer,
	contestId: string,
	id: string
): Promise<void> {
	const [a] = await db
		.select({ body: announcements.body })
		.from(announcements)
		.where(and(eq(announcements.id, id), eq(announcements.contestId, contestId)))
		.limit(1);
	if (!a) return;
	await db.batch([
		db.delete(announcements).where(eq(announcements.id, id)),
		activityRow(db, viewer, {
			contestId,
			action: 'announcement.deleted',
			target: a.body.slice(0, 80)
		})
	]);
}

/** Every clarification in a contest for judges, newest first, with real team names. */
export async function staffClarifications(db: Db, contestId: string) {
	return db
		.select({
			id: clarifications.id,
			problemId: clarifications.problemId,
			question: clarifications.question,
			answer: clarifications.answer,
			public: clarifications.public,
			createdAt: clarifications.createdAt,
			answeredAt: clarifications.answeredAt,
			team: teams.name,
			alias: teams.alias
		})
		.from(clarifications)
		.innerJoin(teams, eq(teams.id, clarifications.teamId))
		.where(eq(clarifications.contestId, contestId))
		.orderBy(desc(clarifications.createdAt))
		.limit(500);
}

/**
 * A site account joins an open contest as a team of one (PLAN.md section 2). Site admins and the
 * contest's staff join as unofficial teams (section 9.6).
 */
export async function joinContest(
	db: Db,
	viewer: Viewer,
	contest: Contest,
	divisionId: string | null
): Promise<string | null> {
	if (viewer.kind !== 'account') return 'Sign in with a site account to join.';
	if (contest.visibility !== 'open') return 'Only open contests take new teams.';
	if (contest.state === 'closed') return 'This contest is closed.';
	const [staff] = viewer.account.isAdmin
		? [true]
		: await db
				.select({ id: contestStaff.id })
				.from(contestStaff)
				.where(
					and(eq(contestStaff.contestId, contest.id), eq(contestStaff.accountId, viewer.account.id))
				)
				.limit(1);
	await db
		.insert(teams)
		.values({
			id: ulid(),
			contestId: contest.id,
			accountId: viewer.account.id,
			divisionId,
			name: viewer.account.displayName || viewer.account.username,
			unofficial: !!staff
		})
		.onConflictDoNothing();
	return null;
}
