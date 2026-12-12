/**
 * Exports (PLAN.md section 14): final standings, results for coaches, and a full contest archive
 * in R2. Standings come from the judge board, which every freeze leaves alone, so they're the
 * real results. Masked exports use aliases and leave out affiliations, like the public board.
 * Unofficial teams stay in, marked, with no place among the official teams (section 9.6).
 */
import { and, asc, desc, eq, inArray } from 'drizzle-orm';
import { strToU8, zipSync } from 'fflate';
import type { Db } from './db/index.ts';
import {
	activity,
	announcements,
	balloons,
	clarifications,
	contestPauses,
	contestProblems,
	divisions,
	languages,
	problemVersions,
	rejudges,
	submissions,
	teams,
	testResults,
	verdictChanges
} from './db/schema.ts';
import { blobKey } from './blob-key.ts';
import { roomStub } from './judging/stubs.ts';
import { ulid } from './ids.ts';
import { problemsFor, rowsFor, type Board, type BoardRow, type Cell } from '../board.ts';
import type { Contest } from './auth.ts';

export type TeamInfo = {
	id: string;
	name: string;
	affiliation: string | null;
	alias: string | null;
	seat: string | null;
	divisionId: string | null;
	unofficial: boolean;
};

export type Standings = {
	board: Board;
	teams: Map<string, TeamInfo>;
	divisions: { id: string; name: string }[];
};

/** The judge board from the contest room, with each team's details. */
export async function loadStandings(db: Db, env: Env, contest: Contest): Promise<Standings | null> {
	const [msg, list, divs] = await Promise.all([
		roomStub(env, contest.id).board(contest.id, { kind: 'staff' }),
		db
			.select({
				id: teams.id,
				name: teams.name,
				affiliation: teams.affiliation,
				alias: teams.alias,
				seat: teams.seat,
				divisionId: teams.divisionId,
				unofficial: teams.unofficial
			})
			.from(teams)
			.where(eq(teams.contestId, contest.id)),
		db
			.select({ id: divisions.id, name: divisions.name })
			.from(divisions)
			.where(eq(divisions.contestId, contest.id))
			.orderBy(asc(divisions.name))
	]);
	if (!msg?.judgeBoard) return null;
	return { board: msg.judgeBoard, teams: new Map(list.map((t) => [t.id, t])), divisions: divs };
}

/**
 * The board for one division (or everyone), with masked names if asked. Returns a board the
 * Scoreboard component can show.
 */
export function standingsBoard(s: Standings, divisionId: string | null, masked: boolean): Board {
	const rows: BoardRow[] = rowsFor(s.board, divisionId).map((r) => {
		const t = s.teams.get(r.teamId);
		return {
			...r,
			name: masked ? (t?.alias ?? 'Team') : r.name,
			affiliation: masked ? null : r.affiliation,
			rank: divisionId ? r.divisionRank : r.rank
		};
	});
	return {
		...s.board,
		problems: problemsFor(s.board, divisionId),
		divisions: divisionId
			? s.board.divisions.filter((d) => d.id === divisionId)
			: s.board.divisions,
		rows
	};
}

const csvCell = (v: string | number | null | undefined) => {
	const s = v === null || v === undefined ? '' : String(v);
	// A leading = + - or @ makes spreadsheets run the cell as a formula.
	const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
	return /[",\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
};
export const csvLine = (cells: (string | number | null | undefined)[]) =>
	cells.map(csvCell).join(',') + '\r\n';

/** Tries on a cell: every counted attempt, plus the solve. */
export const triesOf = (c: Cell | undefined) => (c ? c.attempts + (c.solved ? 1 : 0) : 0);

/** Standings as CSV: one row per team, with each problem's solve time and tries. */
export function standingsCsv(s: Standings, divisionId: string | null, masked: boolean): string {
	const b = standingsBoard(s, divisionId, masked);
	const divName = new Map(s.divisions.map((d) => [d.id, d.name]));
	const head = [
		'Place',
		'Team',
		...(masked ? [] : ['Affiliation']),
		...(divisionId || !s.divisions.length ? [] : ['Division', 'Division place']),
		'Unofficial',
		b.points ? 'Score' : 'Solved',
		b.permanent ? 'Rejected tries' : 'Penalty',
		...b.problems.flatMap((p) => [`${p.letter} time`, `${p.letter} tries`])
	];
	let out = '﻿' + csvLine(head);
	for (const r of b.rows) {
		const original = s.board.rows.find((x) => x.teamId === r.teamId)!;
		out += csvLine([
			r.rank,
			r.name,
			...(masked ? [] : [r.affiliation]),
			...(divisionId || !s.divisions.length
				? []
				: [r.divisionId ? (divName.get(r.divisionId) ?? '') : '', original.divisionRank]),
			r.unofficial ? 'yes' : '',
			b.points ? r.score : r.solved,
			r.penalty,
			...b.problems.flatMap((p) => {
				const c = r.cells[p.id];
				return [c?.solved ? (c.minutes ?? 'solved') : '', triesOf(c) || ''];
			})
		]);
	}
	return out;
}

export type TeamSubmission = {
	id: string;
	teamId: string;
	problemId: string;
	language: string;
	verdict: string | null;
	published: boolean;
	contestTimeMs: number | null;
	afterContest: boolean;
	createdAt: number;
};

/** Every team's submissions, oldest first, for coach summaries. Unpublished verdicts stay hidden. */
export async function teamSubmissions(db: Db, contestId: string): Promise<TeamSubmission[]> {
	const rows = await db
		.select({
			id: submissions.id,
			teamId: submissions.teamId,
			problemId: submissions.problemId,
			language: languages.name,
			verdict: submissions.verdict,
			published: submissions.published,
			contestTimeMs: submissions.contestTimeMs,
			afterContest: submissions.afterContest,
			createdAt: submissions.createdAt
		})
		.from(submissions)
		.innerJoin(languages, eq(languages.id, submissions.languageId))
		.where(eq(submissions.contestId, contestId))
		.orderBy(asc(submissions.createdAt));
	return rows.flatMap((r) =>
		r.teamId ? [{ ...r, teamId: r.teamId, verdict: r.published ? r.verdict : null }] : []
	);
}

// ---------------------------------------------------------------------------------------------
// Archive
// ---------------------------------------------------------------------------------------------

/** Sources go in the archive up to this many bytes in total, so the zip fits in memory. */
const SOURCE_BUDGET = 32 * 1024 * 1024;

export const archivePrefix = (contestId: string) => `archives/${contestId}/`;

export type ArchiveInfo = { id: string; size: number; at: number };

/** Archives saved for a contest, newest first. */
export async function listArchives(files: R2Bucket, contestId: string): Promise<ArchiveInfo[]> {
	const prefix = archivePrefix(contestId);
	const listed = await files.list({ prefix, limit: 100 });
	return listed.objects
		.map((o) => ({
			id: o.key.slice(prefix.length, -'.zip'.length),
			size: o.size,
			at: o.uploaded.getTime()
		}))
		.sort((a, b) => b.at - a.at);
}

const json = (v: unknown) => strToU8(JSON.stringify(v, null, 2));

/**
 * Writes the whole contest to one zip in R2: settings, problems, teams, submissions with their
 * sources and test results, the audit log, clarifications and the standings. Secrets (audience
 * tokens, password hashes, lease tokens) stay out.
 */
export async function writeArchive(
	db: Db,
	env: Env,
	contest: Contest
): Promise<{ id: string; size: number; skippedSources: number }> {
	const id = contest.id;
	const [pauses, divs, probs, teamList, subs, verdicts, rjs, clars, notes, log, balls] =
		await Promise.all([
			db.select().from(contestPauses).where(eq(contestPauses.contestId, id)),
			db
				.select({ id: divisions.id, name: divisions.name, aliasPrefix: divisions.aliasPrefix })
				.from(divisions)
				.where(eq(divisions.contestId, id)),
			db
				.select({
					problemId: contestProblems.problemId,
					letter: contestProblems.letter,
					version: contestProblems.version,
					divisions: contestProblems.divisions,
					title: problemVersions.title,
					kind: problemVersions.kind,
					settings: problemVersions.settings
				})
				.from(contestProblems)
				.innerJoin(
					problemVersions,
					and(
						eq(problemVersions.problemId, contestProblems.problemId),
						eq(problemVersions.version, contestProblems.version)
					)
				)
				.where(eq(contestProblems.contestId, id)),
			db
				.select({
					id: teams.id,
					name: teams.name,
					affiliation: teams.affiliation,
					alias: teams.alias,
					seat: teams.seat,
					divisionId: teams.divisionId,
					extensionMs: teams.extensionMs,
					unofficial: teams.unofficial,
					accountId: teams.accountId,
					contestLoginId: teams.contestLoginId
				})
				.from(teams)
				.where(eq(teams.contestId, id)),
			db
				.select({
					id: submissions.id,
					teamId: submissions.teamId,
					problemId: submissions.problemId,
					version: submissions.version,
					languageId: submissions.languageId,
					sourceName: languages.sourceName,
					sourceHash: submissions.sourceHash,
					sourceSize: submissions.sourceSize,
					contestTimeMs: submissions.contestTimeMs,
					afterContest: submissions.afterContest,
					state: submissions.state,
					verdict: submissions.verdict,
					published: submissions.published,
					timeMs: submissions.timeMs,
					memoryKb: submissions.memoryKb,
					compileOutput: submissions.compileOutput,
					judgeMessage: submissions.judgeMessage,
					note: submissions.note,
					createdAt: submissions.createdAt,
					judgedAt: submissions.judgedAt
				})
				.from(submissions)
				.innerJoin(languages, eq(languages.id, submissions.languageId))
				.where(eq(submissions.contestId, id))
				.orderBy(asc(submissions.createdAt)),
			db
				.select()
				.from(verdictChanges)
				.where(eq(verdictChanges.contestId, id))
				.orderBy(asc(verdictChanges.at)),
			db.select().from(rejudges).where(eq(rejudges.contestId, id)),
			db.select().from(clarifications).where(eq(clarifications.contestId, id)),
			db.select().from(announcements).where(eq(announcements.contestId, id)),
			db.select().from(activity).where(eq(activity.contestId, id)).orderBy(desc(activity.at)),
			db.select().from(balloons).where(eq(balloons.contestId, id))
		]);
	const results = [];
	const subIds = subs.map((s) => s.id);
	for (let i = 0; i < subIds.length; i += 90) {
		results.push(
			...(await db
				.select({
					submissionId: testResults.submissionId,
					ord: testResults.ord,
					verdict: testResults.verdict,
					timeMs: testResults.timeMs,
					wallMs: testResults.wallMs,
					memoryKb: testResults.memoryKb,
					exitCode: testResults.exitCode,
					signal: testResults.signal,
					skipped: testResults.skipped,
					message: testResults.message
				})
				.from(testResults)
				.where(inArray(testResults.submissionId, subIds.slice(i, i + 90))))
		);
	}

	const zip: Record<string, Uint8Array> = {};
	let budget = SOURCE_BUDGET;
	let skipped = 0;
	for (let i = 0; i < subs.length; i += 25) {
		const chunk = subs.slice(i, i + 25);
		const bodies = await Promise.all(
			chunk.map(async (s) => {
				if (s.sourceSize > budget) return null;
				budget -= s.sourceSize;
				const o = await env.FILES.get(blobKey(s.sourceHash));
				return o ? new Uint8Array(await o.arrayBuffer()) : null;
			})
		);
		chunk.forEach((s, j) => {
			const body = bodies[j];
			if (body) zip[`sources/${s.id}/${s.sourceName}`] = body;
			else skipped++;
		});
	}

	const standings = await loadStandings(db, env, contest);
	const { audienceToken: _a, reveal: _r, ...contestRow } = contest;
	zip['README.txt'] = strToU8(
		[
			`${contest.name}: contest archive from SwiftJudge, saved ${new Date().toISOString()}.`,
			'',
			'Times are UTC milliseconds. Contest times (contestTimeMs) count from the start, minus pauses.',
			'verdict_changes.json is the audit log of every official verdict.',
			'sources/<submission id>/ holds each submission as the team sent it.',
			skipped ? `${skipped} sources were left out to keep the archive small.` : '',
			''
		].join('\n')
	);
	zip['contest.json'] = json({ ...contestRow, pauses, divisions: divs });
	zip['problems.json'] = json(probs);
	zip['teams.json'] = json(teamList);
	zip['submissions.json'] = json(subs);
	zip['test_results.json'] = json(results);
	zip['verdict_changes.json'] = json(verdicts);
	zip['rejudges.json'] = json(rjs);
	zip['clarifications.json'] = json(clars);
	zip['announcements.json'] = json(notes);
	zip['activity.json'] = json(log);
	zip['balloons.json'] = json(balls);
	if (standings) zip['standings.csv'] = strToU8(standingsCsv(standings, null, false));

	const bytes = zipSync(zip, { level: 6 });
	const archiveId = ulid();
	await env.FILES.put(`${archivePrefix(id)}${archiveId}.zip`, bytes, {
		httpMetadata: { contentType: 'application/zip' }
	});
	return { id: archiveId, size: bytes.byteLength, skippedSources: skipped };
}
