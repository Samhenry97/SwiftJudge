/**
 * Solving archived problems outside any contest (PLAN.md section 6.2): the problem page's data,
 * and its sample runs, custom input and test box queries. Practice runs go to the "practice"
 * room's box lane, and rate limits count per account.
 */
import { and, asc, desc, eq, isNull } from 'drizzle-orm';
import type { Db } from './db/index.ts';
import { languages, problemTests, submissions } from './db/schema.ts';
import { getBlobText } from './blobs.ts';
import { archivedProblem, solverCount } from './archive.ts';
import { getFiles, getProblemTags } from './problems.ts';
import { listLanguages } from './languages.ts';
import { renderVersion } from './statement.ts';
import { resolveSettings, SYSTEM_DEFAULTS, effectiveLimits, type Settings } from '../settings.ts';
import { checkSource, languageAvailable } from './judging/submit.ts';
import {
	buildRun,
	checkRunInput,
	MAX_RUN_INPUT_BYTES,
	runError,
	runSourceKey,
	type RunMode,
	type RunOutcome
} from './judging/runs.ts';
import { randomToken, sha256Hex } from './ids.ts';
import { PRACTICE_ROOM } from './judging/rules.ts';
import { roomStub } from './judging/stubs.ts';
import {
	KEPT,
	logQuery,
	queriesLeft,
	queryCount,
	recentQueries,
	type Asker
} from './judging/testbox.ts';
import type { RunResponse } from './judging/protocol.ts';

/** Samples bigger than this show as a download link, not inline. */
const SAMPLE_SHOW_BYTES = 16 * 1024;

export type PracticeProblem = NonNullable<Awaited<ReturnType<typeof archivedProblem>>> & {
	settings: Settings;
};

/** A problem version someone is solving, in practice or a contest, with its settings. */
export type SolveTarget = Pick<PracticeProblem, 'problem' | 'version' | 'settings'>;

/**
 * Where runs go and who they count against. `who` keys the rate limits: an account in practice,
 * a team in a contest. Both come from the session.
 */
export type RunPlace = {
	room: string;
	who: string;
	asker: Asker;
	languages: { id: string }[];
	/** Contest time now, logged with test box queries for their penalty. */
	contestTimeMs?: number | null;
};

export async function loadPracticeProblem(db: Db, slug: string): Promise<PracticeProblem | null> {
	const row = await archivedProblem(db, slug);
	if (!row) return null;
	return { ...row, settings: resolveSettings(SYSTEM_DEFAULTS, null, row.version.settings) };
}

export async function practiceLanguages(db: Db, settings: Settings) {
	return (await listLanguages(db)).filter((l) => languageAvailable(l, settings));
}

export type Sample = {
	ord: number;
	name: string;
	input: string | null;
	answer: string | null;
	interaction: string | null;
};

/** The problem's samples with their text, for the page and for matching edited input. */
export async function loadSamples(db: Db, p: SolveTarget): Promise<Sample[]> {
	const rows = await db
		.select()
		.from(problemTests)
		.where(
			and(
				eq(problemTests.problemId, p.problem.id),
				eq(problemTests.version, p.version.version),
				eq(problemTests.isSample, true)
			)
		)
		.orderBy(asc(problemTests.ord));
	const text = (hash: string | null, size: number) =>
		hash && size <= SAMPLE_SHOW_BYTES ? getBlobText(hash) : Promise.resolve(null);
	return Promise.all(
		rows.map(async (t) => ({
			ord: t.ord,
			name: t.name,
			input: await text(t.inputHash, t.inputSize),
			answer: await text(t.answerHash, t.answerSize),
			interaction: t.interactionHash ? await getBlobText(t.interactionHash) : null
		}))
	);
}

/** Everything the practice problem page shows. */
export async function practicePage(
	db: Db,
	p: PracticeProblem,
	accountId: string | null,
	showTags: boolean
) {
	const { problem, version, settings } = p;
	const [problemFiles, samples, langs, tagRows, solvers, mine, firstAc] = await Promise.all([
		getFiles(db, problem.id, version.version),
		loadSamples(db, p),
		practiceLanguages(db, settings),
		showTags ? getProblemTags(db, problem.id) : Promise.resolve([]),
		solverCount(db, problem.id),
		accountId
			? db
					.select({
						id: submissions.id,
						verdict: submissions.verdict,
						state: submissions.state,
						createdAt: submissions.createdAt,
						language: languages.name
					})
					.from(submissions)
					.innerJoin(languages, eq(languages.id, submissions.languageId))
					.where(
						and(
							eq(submissions.problemId, problem.id),
							eq(submissions.accountId, accountId),
							isNull(submissions.contestId)
						)
					)
					.orderBy(desc(submissions.id))
					.limit(20)
			: Promise.resolve([]),
		// Its own query, so an old solve still counts once it drops out of the recent list.
		accountId
			? db
					.select({ id: submissions.id })
					.from(submissions)
					.where(
						and(
							eq(submissions.problemId, problem.id),
							eq(submissions.accountId, accountId),
							isNull(submissions.contestId),
							eq(submissions.state, 'done'),
							eq(submissions.verdict, 'AC')
						)
					)
					.orderBy(asc(submissions.id))
					.limit(1)
			: Promise.resolve([])
	]);
	let testbox = null;
	if (version.kind === 'testbox') {
		const who = accountId ? { accountId } : null;
		const used = who ? await queryCount(db, who, problem.id) : 0;
		testbox = {
			cap: settings.testbox.queryCap,
			left: queriesLeft(settings.testbox.queryCap, used),
			rate: settings.rateLimits.testboxQueries,
			inputKb: MAX_RUN_INPUT_BYTES / 1024,
			kept: KEPT,
			queries: who ? await recentQueries(db, { who, problemId: problem.id }) : []
		};
	}
	return {
		problem: {
			slug: problem.slug,
			title: version.title,
			kind: version.kind,
			difficulty: problem.difficulty
		},
		statement: renderVersion(problem.slug, version.version, version.statementMd, problemFiles),
		attachments: problemFiles
			.filter((f) => f.kind === 'attachment')
			.map((f) => ({ name: f.name, size: f.size })),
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
		solvers,
		mine,
		/** Your first accepted submission, if you've solved it. */
		solvedId: firstAc[0]?.id ?? null,
		testbox
	};
}

/** What a run shows: one result per input, labelled, with the expected answer for samples. */
export type RunView = {
	compile: { ok: boolean; output: string };
	results: (RunResponse['results'][number] & {
		label: string;
		input: string | null;
		expected: string | null;
	})[];
};

const normal = (s: string) => s.replace(/\r\n/g, '\n');

/**
 * What a run's message may tell the person who ran it. A Judging Error's detail is ours, and
 * messages from an interactor or custom checker are for judges (PLAN.md section 7.1), apart from
 * the agent's own idle-limit hint. The agent's own messages about exit codes and comparing
 * output get through.
 */
export function messageForTeam(verdict: string, message: string, judgeProgram: boolean): string {
	if (verdict === 'JE') return 'Something went wrong on our side. Try again in a minute.';
	if (!judgeProgram) return message;
	return message.startsWith('Idle limit') ? message : '';
}

/**
 * A sample run or custom input. Input that still matches a sample runs as that sample, so the
 * result shows the expected output (PLAN.md section 8).
 */
export async function practiceRun(
	db: Db,
	env: Env,
	p: PracticeProblem,
	accountId: string,
	o: RunInput
): Promise<RunOutcome & { view?: RunView }> {
	return solveRun(db, env, p, await practicePlace(db, p, accountId), o);
}

const practicePlace = async (db: Db, p: SolveTarget, accountId: string): Promise<RunPlace> => ({
	room: PRACTICE_ROOM,
	who: accountId,
	asker: { accountId },
	languages: await practiceLanguages(db, p.settings)
});

export type RunInput = {
	languageId: string;
	source: string;
	input: string | null;
	sample: number | null;
};

/** A sample run or custom input, in practice or a contest. */
export async function solveRun(
	db: Db,
	env: Env,
	p: SolveTarget,
	place: RunPlace,
	o: RunInput
): Promise<RunOutcome & { view?: RunView }> {
	if (!place.languages.some((l) => l.id === o.languageId))
		return runError('Pick a language first.');
	if (!o.source.trim()) return runError('Write or upload some code first.');
	const tooBig = checkSource(o.source, p.settings);
	if (tooBig) return runError(tooBig);
	const samples = await loadSamples(db, p);
	let mode: RunMode;
	let chosen: Sample[] = [];
	if (o.input === null) {
		chosen = o.sample ? samples.filter((s) => s.ord === o.sample) : samples;
		if (!chosen.length) return runError('This problem has no samples.');
		mode = { kind: 'samples', ords: chosen.map((s) => s.ord) };
	} else {
		const tooBig = checkRunInput(o.input);
		if (tooBig) return runError(tooBig);
		const match = samples.find((s) => s.input !== null && normal(s.input) === normal(o.input!));
		if (match) {
			chosen = [match];
			mode = { kind: 'samples', ords: [match.ord] };
		} else mode = { kind: 'custom', input: normal(o.input) };
	}
	// The source waits in R2 only while the run does. Runs are never kept.
	const bytes = new TextEncoder().encode(o.source);
	const source = { hash: await sha256Hex(bytes), key: runSourceKey(randomToken()) };
	await env.FILES.put(source.key, bytes);
	let out: RunOutcome;
	try {
		const job = await buildRun(db, {
			problemId: p.problem.id,
			version: p.version.version,
			settings: p.settings,
			languageId: o.languageId,
			source,
			mode
		});
		if ('error' in job) return runError(job.error);
		out = await roomStub(env, place.room).run(place.room, job, place.who, {
			kind: 'sample',
			...p.settings.rateLimits.sampleRuns
		});
	} finally {
		await env.FILES.delete(source.key);
	}
	if (!out.ok) return out;
	if (out.response.error) return runError(`The judge couldn't run this: ${out.response.error}`);
	const judgeProgram = p.version.kind === 'interactive' || !!p.version.programs?.checker;
	const view: RunView = {
		compile: out.response.compile,
		results: out.response.results.map((r, i) => {
			const s = chosen[i];
			return {
				...r,
				message: messageForTeam(r.verdict, r.message ?? '', judgeProgram),
				label: s ? `Sample ${samples.indexOf(s) + 1}` : 'Your input',
				input: s ? s.input : normal(o.input ?? ''),
				expected: s ? s.answer : null
			};
		})
	};
	return { ...out, view };
}

/** A test box query (PLAN.md section 7.2), checked against the cap and logged. */
export async function practiceQuery(
	db: Db,
	env: Env,
	p: PracticeProblem,
	accountId: string,
	input: string
): Promise<RunOutcome> {
	return solveQuery(db, env, p, await practicePlace(db, p, accountId), input);
}

/** A test box query in practice or a contest. */
export async function solveQuery(
	db: Db,
	env: Env,
	p: SolveTarget,
	place: RunPlace,
	input: string
): Promise<RunOutcome> {
	const tooBig = checkRunInput(input);
	if (tooBig) return runError(tooBig);
	const who = place.asker;
	const left = queriesLeft(p.settings.testbox.queryCap, await queryCount(db, who, p.problem.id));
	if (left === 0) return runError("You've used all your queries for this problem.");
	const job = await buildRun(db, {
		problemId: p.problem.id,
		version: p.version.version,
		settings: p.settings,
		mode: { kind: 'testbox', input: normal(input) }
	});
	if ('error' in job) return runError(job.error);
	const out = await roomStub(env, place.room).run(place.room, job, place.who, {
		kind: 'testbox',
		...p.settings.rateLimits.testboxQueries
	});
	if (!out.ok) return out;
	const r = out.response.results[0];
	if (out.response.error || !r) {
		return runError(`The judge couldn't run this: ${out.response.error ?? 'no result'}`);
	}
	await logQuery(db, {
		who,
		problemId: p.problem.id,
		version: p.version.version,
		input: normal(input),
		result: r,
		contestTimeMs: place.contestTimeMs
	});
	return out;
}
