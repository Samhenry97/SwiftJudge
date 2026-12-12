/**
 * Runs nobody records: sample runs, custom input (PLAN.md section 8) and test box queries
 * (section 7.2). The Worker builds the agent's request here, the room queues it in the box lane
 * and waits for a slot to run it, and the answer goes straight back to the page. Nothing is
 * kept, except that test box queries are logged for judges (testbox.ts). The source waits in R2
 * while the run does, and the page deletes it after.
 */
import { and, asc, eq, inArray } from 'drizzle-orm';
import type { Db } from '../db/index.ts';
import { languages, problemTests, problemVersions } from '../db/schema.ts';
import { effectiveLimits, type Settings } from '../../settings.ts';
import { agentProgram, programLanguages } from './programs.ts';
import type { AgentProgram, RunRequest, RunResponse } from './protocol.ts';

/**
 * A run ready for a slot: the agent's request and the cached files it reads. `keys` gives the R2
 * key for any file not stored under its hash, which is the submission's source: runs aren't
 * recorded, so it sits under a temporary key (`runSourceKey`) only while the run waits.
 */
export type RunJob = { request: RunRequest; files: string[]; keys?: Record<string, string> };

/** Where a run's source waits in R2. The page deletes it once the run comes back. */
export const runSourceKey = (id: string) => `runs/${id}`;

/** A source file the agent fetches by hash from `key` in R2. */
export type SourceRef = { hash: string; key: string };

/** How much stdout, stderr and transcript each run shows. */
export const RUN_KEEP_BYTES = 64 * 1024;
/** Custom input and test box queries can be at most this big. */
export const MAX_RUN_INPUT_BYTES = 256 * 1024;

export type RunMode =
	| { kind: 'samples'; ords: number[] }
	| { kind: 'custom'; input: string }
	| { kind: 'testbox'; input: string };

export type RunOutcome =
	{ ok: true; response: RunResponse } | { ok: false; error: string; retryAfterS?: number };

export const runError = (error: string, retryAfterS?: number): RunOutcome => ({
	ok: false,
	error,
	retryAfterS
});

/** Checks a custom input or query before anything runs. */
export function checkRunInput(input: string): string | null {
	if (new TextEncoder().encode(input).byteLength > MAX_RUN_INPUT_BYTES) {
		return `Input can be at most ${MAX_RUN_INPUT_BYTES / 1024} KB.`;
	}
	return null;
}

/**
 * Builds the agent's request for a run against one problem version. The caller has already
 * checked who may run what, and that the language is allowed.
 */
export async function buildRun(
	db: Db,
	o: {
		problemId: string;
		version: number;
		settings: Settings;
		/** The submission. Not needed for test box queries. */
		languageId?: string;
		source?: SourceRef;
		mode: RunMode;
	}
): Promise<RunJob | { error: string }> {
	const [v] = await db
		.select({ kind: problemVersions.kind, programs: problemVersions.programs })
		.from(problemVersions)
		.where(and(eq(problemVersions.problemId, o.problemId), eq(problemVersions.version, o.version)));
	if (!v) return { error: 'That problem version is missing.' };
	const programs = v.programs;
	const langIds = [...programLanguages(programs)];
	if (o.languageId) langIds.push(o.languageId);
	const langs = langIds.length
		? await db.select().from(languages).where(inArray(languages.id, langIds))
		: [];

	const files: string[] = [];
	const add = (ref: Parameters<typeof agentProgram>[0] | undefined, what: string) => {
		if (!ref) return undefined;
		const p = agentProgram(ref, langs, what);
		if ('error' in p) throw new Error(p.error);
		files.push(...p.files);
		return p.program;
	};

	try {
		const comparison = { ...o.settings.comparison };
		if (o.mode.kind === 'testbox') {
			if (v.kind !== 'testbox' || !programs.testbox) {
				return { error: "This problem doesn't take test box queries." };
			}
			const program = add(programs.testbox, 'test box program')!;
			const lang = langs.find((l) => l.id === programs.testbox!.languageId)!;
			return {
				request: {
					kind: 'testbox',
					submission: program,
					program,
					limits: limitsFor(o.settings, lang),
					comparison,
					inputs: [{ input: o.mode.input }],
					keepOutputBytes: RUN_KEEP_BYTES
				},
				files
			};
		}

		const lang = langs.find((l) => l.id === o.languageId);
		if (!lang || o.source === undefined) return { error: 'Pick a language first.' };
		const submission: AgentProgram = {
			sourceName: lang.sourceName,
			sourceHash: o.source.hash,
			compileCmd: lang.compileCmd,
			runCmd: lang.runCmd,
			maxProcesses: lang.maxProcesses
		};
		const interactive = v.kind === 'interactive';
		if (interactive && !programs.interactor) {
			return { error: 'This interactive problem has no interactor yet.' };
		}
		let inputs: RunRequest['inputs'];
		if (o.mode.kind === 'samples') {
			const ords = o.mode.ords;
			const samples = await db
				.select({
					ord: problemTests.ord,
					inputHash: problemTests.inputHash,
					answerHash: problemTests.answerHash
				})
				.from(problemTests)
				.where(
					and(
						eq(problemTests.problemId, o.problemId),
						eq(problemTests.version, o.version),
						eq(problemTests.isSample, true),
						ords.length ? inArray(problemTests.ord, ords) : undefined
					)
				)
				.orderBy(asc(problemTests.ord));
			if (!samples.length) return { error: 'This problem has no samples.' };
			inputs = samples.map((s) => ({ inputHash: s.inputHash, answerHash: s.answerHash }));
			files.push(...samples.flatMap((s) => [s.inputHash, s.answerHash]));
		} else {
			inputs = [{ input: o.mode.input }];
		}
		return {
			request: {
				kind: interactive ? 'interactive' : 'standard',
				submission,
				limits: limitsFor(o.settings, lang),
				comparison,
				checker: interactive ? undefined : add(programs.checker, 'checker'),
				interactor: interactive ? add(programs.interactor, 'interactor') : undefined,
				inputs,
				keepOutputBytes: RUN_KEEP_BYTES
			},
			files: [...new Set([...files, o.source.hash])],
			keys: { [o.source.hash]: o.source.key }
		};
	} catch (e) {
		return { error: (e as Error).message };
	}
}

function limitsFor(
	settings: Settings,
	lang: { timeFactor: number; memoryFactor: number }
): RunRequest['limits'] {
	const limits = effectiveLimits(settings, lang);
	return {
		timeMs: limits.timeLimitMs,
		timeMode: 'per_test',
		memoryMb: limits.memoryLimitMb,
		baseMemoryMb: settings.memoryLimitMb,
		outputKb: settings.outputLimitKb
	};
}

/** The longest a slot waits on the agent for a run: three times the limits plus compiling. */
export const runCapMs = (req: RunRequest) =>
	3 * req.limits.timeMs * Math.max(1, req.inputs.length) + 2 * 60_000;
