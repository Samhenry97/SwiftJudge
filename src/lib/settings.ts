/**
 * Contest and problem settings (PLAN.md section 5).
 *
 * Settings are stored as partial JSON on contests and problem versions. Code reads them only
 * through `resolveSettings`, which fills each value from the problem, then the contest, then the
 * system default. Safe to import in the browser, so the editors can show where values come from.
 */
import {
	PUBLISHABLE_VERDICTS,
	VERDICTS,
	type PublishableVerdict,
	type Verdict
} from './verdicts.ts';

export type Publish = 'auto' | 'hold';
export type TimeLimitMode = 'per_test' | 'total';
export type Rate = { count: number; seconds: number };

/** Settings a problem can override. */
export interface ProblemSettings {
	/** CPU time, before the language's time factor. */
	timeLimitMs: number;
	timeLimitMode: TimeLimitMode;
	/** Before the language's memory factor. */
	memoryLimitMb: number;
	outputLimitKb: number;
	publish: Record<PublishableVerdict, Publish>;
	comparison: {
		/** Accept output that differs only in line endings, trailing spaces and trailing blank lines. */
		lenientWhitespace: boolean;
		/** Float tolerance. Null means compare tokens exactly. */
		floatAbs: number | null;
		floatRel: number | null;
	};
	sampleTieBreaker: boolean;
	points: number;
	testbox: { queryCap: number | null; queryPenaltyMinutes: number };
}

/** Settings only a contest can set. */
export interface ContestOnlySettings {
	penaltyMinutes: number;
	/** Rejected verdicts that count as attempts for penalty. */
	attemptVerdicts: Verdict[];
	rateLimits: {
		submissions: Rate;
		sampleRuns: Rate;
		testboxQueries: Rate;
		clarifications: Rate;
		sourceKb: number;
	};
	showTags: boolean;
	/** Aliases instead of team names for teams and the audience (PLAN.md section 9.4). */
	maskNames: boolean;
	/** Show real names once the public board unfreezes, without an admin doing it. */
	unmaskOnUnfreeze: boolean;
	/** Show unofficial teams below the official ones on the public board (section 9.6). */
	showUnofficial: boolean;
	/** Keep making balloons for solves during the freeze (section 11). */
	balloonsDuringFreeze: boolean;
	/** Locks the audience projector to a colour mode. */
	projectorTheme: 'auto' | 'light' | 'dark';
	/** Judge containers per lane (PLAN.md section 3). */
	pools: { judge: number; box: number };
	/**
	 * How many of each pool stay running while idle, from `leadMinutes` before the start to the
	 * end. Null keeps the whole pool warm. Contests without a start time never warm.
	 */
	warm: { judge: number | null; box: number | null; leadMinutes: number };
	/** Language IDs turned off for this contest. Site-wide disabled languages are off everywhere. */
	disabledLanguages: string[];
}

export type Settings = ProblemSettings & ContestOnlySettings;

type DeepPartial<T> = {
	[K in keyof T]?: T[K] extends unknown[] ? T[K] : T[K] extends object ? DeepPartial<T[K]> : T[K];
};
export type ContestOverrides = DeepPartial<Settings>;
export type ProblemOverrides = DeepPartial<ProblemSettings>;

/**
 * The most a contest can allow for one source file. Sources live in R2, and the judge gets them
 * as cached files, so the limit only guards the browser and the form post.
 */
export const MAX_SOURCE_KB = 16 * 1024;

export const SYSTEM_DEFAULTS: Settings = {
	timeLimitMs: 2000,
	timeLimitMode: 'per_test',
	memoryLimitMb: 256,
	outputLimitKb: 8192,
	publish: {
		AC: 'auto',
		WA: 'auto',
		PE: 'hold',
		TLE: 'auto',
		MLE: 'auto',
		OLE: 'auto',
		RE: 'auto',
		CE: 'auto'
	},
	comparison: { lenientWhitespace: true, floatAbs: null, floatRel: null },
	sampleTieBreaker: false,
	points: 1,
	testbox: { queryCap: null, queryPenaltyMinutes: 0 },
	penaltyMinutes: 20,
	attemptVerdicts: ['WA', 'PE', 'TLE', 'MLE', 'OLE', 'RE'],
	rateLimits: {
		submissions: { count: 1, seconds: 10 },
		sampleRuns: { count: 10, seconds: 60 },
		testboxQueries: { count: 10, seconds: 60 },
		clarifications: { count: 5, seconds: 60 },
		sourceKb: 8192
	},
	showTags: false,
	maskNames: false,
	unmaskOnUnfreeze: false,
	showUnofficial: true,
	balloonsDuringFreeze: true,
	projectorTheme: 'auto',
	pools: { judge: 8, box: 2 },
	warm: { judge: null, box: null, leadMinutes: 5 },
	disabledLanguages: []
};

/** Hard bounds, so a typo can't ask for a 10-minute time limit or 100 judges. */
export const MAX_POOL = { judge: 32, box: 8 };
export const MAX_WARM_LEAD_MINUTES = 60;

/** Top-level keys a problem may set. */
export const PROBLEM_KEYS = [
	'timeLimitMs',
	'timeLimitMode',
	'memoryLimitMb',
	'outputLimitKb',
	'publish',
	'comparison',
	'sampleTieBreaker',
	'points',
	'testbox'
] as const satisfies readonly (keyof ProblemSettings)[];

const isPlainObject = (v: unknown): v is Record<string, unknown> =>
	typeof v === 'object' && v !== null && !Array.isArray(v);

/** Merges `over` onto `base`. Objects merge key by key, everything else (arrays too) replaces. */
function merge<T>(base: T, over: unknown): T {
	if (!isPlainObject(over) || !isPlainObject(base)) return (over === undefined ? base : over) as T;
	const out: Record<string, unknown> = { ...base };
	for (const [k, v] of Object.entries(over)) {
		if (v === undefined || !(k in base)) continue;
		out[k] = merge((base as Record<string, unknown>)[k], v);
	}
	return out as T;
}

/**
 * The settings in effect for a problem in a contest. Pass `null` for a missing level: practice
 * submissions have no contest, and contest-wide reads have no problem. The overrides should come
 * through `parseContestSettings` or `parseProblemSettings` when they're saved, but stray keys from
 * the database are dropped here too.
 */
export function resolveSettings(system: Settings, contest: unknown, problem: unknown): Settings {
	const contestOver = parseContestSettings(contest).value;
	const problemOver = parseProblemSettings(problem).value;
	return merge(merge(system, contestOver), problemOver);
}

export type Origin = 'system' | 'contest' | 'problem';

/**
 * Where each setting comes from, keyed by dotted path ("publish.WA", "comparison.floatAbs"),
 * for the editors' inherited or overridden labels.
 */
export function settingOrigins(contest: unknown, problem: unknown): Record<string, Origin> {
	const out: Record<string, Origin> = {};
	const walk = (base: unknown, path: string) => {
		if (isPlainObject(base)) {
			for (const [k, v] of Object.entries(base)) walk(v, path ? `${path}.${k}` : k);
			return;
		}
		out[path] = 'system';
	};
	walk(SYSTEM_DEFAULTS, '');
	const mark = (over: unknown, path: string, origin: Origin) => {
		if (isPlainObject(over)) {
			for (const [k, v] of Object.entries(over)) mark(v, path ? `${path}.${k}` : k, origin);
			return;
		}
		if (path in out) out[path] = origin;
	};
	mark(parseContestSettings(contest).value, '', 'contest');
	mark(parseProblemSettings(problem).value, '', 'problem');
	return out;
}

type Parsed<T> = { value: T; errors: string[] };

const int = (v: unknown, min: number, max: number) =>
	typeof v === 'number' && Number.isInteger(v) && v >= min && v <= max;
const num = (v: unknown, min: number, max: number) =>
	typeof v === 'number' && Number.isFinite(v) && v >= min && v <= max;

function parseRate(v: unknown): Rate | undefined {
	if (!isPlainObject(v)) return undefined;
	if (!int(v.count, 1, 1000) || !int(v.seconds, 1, 3600)) return undefined;
	return { count: v.count as number, seconds: v.seconds as number };
}

function parseProblemPart(input: Record<string, unknown>, errors: string[]): ProblemOverrides {
	const out: ProblemOverrides = {};
	const bad = (msg: string) => errors.push(msg);
	if (input.timeLimitMs !== undefined) {
		if (int(input.timeLimitMs, 100, 60_000)) out.timeLimitMs = input.timeLimitMs as number;
		else bad('Set the time limit between 0.1 and 60 seconds.');
	}
	if (input.timeLimitMode !== undefined) {
		if (input.timeLimitMode === 'per_test' || input.timeLimitMode === 'total') {
			out.timeLimitMode = input.timeLimitMode;
		} else bad('Pick per test or total for the time limit.');
	}
	if (input.memoryLimitMb !== undefined) {
		if (int(input.memoryLimitMb, 16, 2048)) out.memoryLimitMb = input.memoryLimitMb as number;
		else bad('Set the memory limit between 16 and 2048 MB.');
	}
	if (input.outputLimitKb !== undefined) {
		if (int(input.outputLimitKb, 1, 65_536)) out.outputLimitKb = input.outputLimitKb as number;
		else bad('Set the output limit between 1 KB and 64 MB.');
	}
	if (input.publish !== undefined) {
		if (isPlainObject(input.publish)) {
			const p: Partial<Record<PublishableVerdict, Publish>> = {};
			for (const v of PUBLISHABLE_VERDICTS) {
				const x = input.publish[v];
				if (x === 'auto' || x === 'hold') p[v] = x;
				else if (x !== undefined) bad(`Pick auto or hold for ${v}.`);
			}
			out.publish = p;
		} else bad('Publishing settings must be a list of verdicts.');
	}
	if (input.comparison !== undefined) {
		const c = input.comparison;
		if (isPlainObject(c)) {
			const o: ProblemOverrides['comparison'] = {};
			if (typeof c.lenientWhitespace === 'boolean') o.lenientWhitespace = c.lenientWhitespace;
			for (const k of ['floatAbs', 'floatRel'] as const) {
				if (c[k] === null || num(c[k], 0, 1)) o[k] = c[k] as number | null;
				else if (c[k] !== undefined) bad('Set float tolerance between 0 and 1, or leave it empty.');
			}
			out.comparison = o;
		}
	}
	if (input.sampleTieBreaker !== undefined) {
		if (typeof input.sampleTieBreaker === 'boolean') out.sampleTieBreaker = input.sampleTieBreaker;
	}
	if (input.points !== undefined) {
		if (int(input.points, 0, 10_000)) out.points = input.points as number;
		else bad('Set points between 0 and 10000.');
	}
	if (input.testbox !== undefined && isPlainObject(input.testbox)) {
		const t = input.testbox;
		const o: ProblemOverrides['testbox'] = {};
		if (t.queryCap === null || int(t.queryCap, 1, 10_000)) o.queryCap = t.queryCap as number | null;
		else if (t.queryCap !== undefined)
			bad('Set the query cap between 1 and 10000, or leave it empty.');
		if (int(t.queryPenaltyMinutes, 0, 600)) o.queryPenaltyMinutes = t.queryPenaltyMinutes as number;
		else if (t.queryPenaltyMinutes !== undefined)
			bad('Set the query penalty between 0 and 600 minutes.');
		out.testbox = o;
	}
	return out;
}

/** Checks a problem's overrides. Invalid values are dropped and described in `errors`. */
export function parseProblemSettings(input: unknown): Parsed<ProblemOverrides> {
	const errors: string[] = [];
	if (input == null) return { value: {}, errors };
	if (!isPlainObject(input)) return { value: {}, errors: ['Settings must be an object.'] };
	return { value: parseProblemPart(input, errors), errors };
}

/** Checks a contest's overrides. Invalid values are dropped and described in `errors`. */
export function parseContestSettings(input: unknown): Parsed<ContestOverrides> {
	const errors: string[] = [];
	if (input == null) return { value: {}, errors };
	if (!isPlainObject(input)) return { value: {}, errors: ['Settings must be an object.'] };
	const out: ContestOverrides = parseProblemPart(input, errors);
	const bad = (msg: string) => errors.push(msg);
	if (input.penaltyMinutes !== undefined) {
		if (int(input.penaltyMinutes, 0, 600)) out.penaltyMinutes = input.penaltyMinutes as number;
		else bad('Set the penalty between 0 and 600 minutes.');
	}
	if (input.attemptVerdicts !== undefined) {
		if (Array.isArray(input.attemptVerdicts)) {
			out.attemptVerdicts = [
				...new Set(input.attemptVerdicts.filter((v): v is Verdict => VERDICTS.includes(v)))
			].filter((v) => v !== 'AC' && v !== 'JE');
		} else bad('Attempt verdicts must be a list.');
	}
	if (input.rateLimits !== undefined && isPlainObject(input.rateLimits)) {
		const r = input.rateLimits;
		const o: ContestOverrides['rateLimits'] = {};
		for (const k of ['submissions', 'sampleRuns', 'testboxQueries', 'clarifications'] as const) {
			if (r[k] === undefined) continue;
			const rate = parseRate(r[k]);
			if (rate) o[k] = rate;
			else bad('Rate limits need a count from 1 to 1000 and a period from 1 to 3600 seconds.');
		}
		if (int(r.sourceKb, 1, MAX_SOURCE_KB)) o.sourceKb = r.sourceKb as number;
		else if (r.sourceKb !== undefined)
			bad(`Set the source size limit between 1 and ${MAX_SOURCE_KB} KB.`);
		out.rateLimits = o;
	}
	if (typeof input.showTags === 'boolean') out.showTags = input.showTags;
	if (typeof input.maskNames === 'boolean') out.maskNames = input.maskNames;
	if (typeof input.unmaskOnUnfreeze === 'boolean') out.unmaskOnUnfreeze = input.unmaskOnUnfreeze;
	if (typeof input.showUnofficial === 'boolean') out.showUnofficial = input.showUnofficial;
	if (typeof input.balloonsDuringFreeze === 'boolean') {
		out.balloonsDuringFreeze = input.balloonsDuringFreeze;
	}
	if (input.projectorTheme !== undefined) {
		if (['auto', 'light', 'dark'].includes(input.projectorTheme as string)) {
			out.projectorTheme = input.projectorTheme as Settings['projectorTheme'];
		} else bad('Pick auto, light or dark for the projector.');
	}
	if (input.pools !== undefined && isPlainObject(input.pools)) {
		const p = input.pools;
		const o: ContestOverrides['pools'] = {};
		if (int(p.judge, 0, MAX_POOL.judge)) o.judge = p.judge as number;
		else if (p.judge !== undefined) bad(`Use 0 to ${MAX_POOL.judge} judges.`);
		if (int(p.box, 0, MAX_POOL.box)) o.box = p.box as number;
		else if (p.box !== undefined) bad(`Use 0 to ${MAX_POOL.box} sample run judges.`);
		out.pools = o;
	}
	if (input.warm !== undefined && isPlainObject(input.warm)) {
		const w = input.warm;
		const o: ContestOverrides['warm'] = {};
		for (const lane of ['judge', 'box'] as const) {
			if (w[lane] === null || int(w[lane], 0, MAX_POOL[lane])) o[lane] = w[lane] as number | null;
			else if (w[lane] !== undefined)
				bad(`Keep 0 to ${MAX_POOL[lane]} judges warm, or the whole pool.`);
		}
		if (int(w.leadMinutes, 0, MAX_WARM_LEAD_MINUTES)) o.leadMinutes = w.leadMinutes as number;
		else if (w.leadMinutes !== undefined)
			bad(`Start warming 0 to ${MAX_WARM_LEAD_MINUTES} minutes before the start.`);
		out.warm = o;
	}
	if (input.disabledLanguages !== undefined) {
		if (Array.isArray(input.disabledLanguages)) {
			out.disabledLanguages = [
				...new Set(
					input.disabledLanguages.filter(
						(id): id is string => typeof id === 'string' && /^[a-z0-9_+-]{1,32}$/.test(id)
					)
				)
			];
		} else bad('Disabled languages must be a list.');
	}
	return { value: out, errors };
}

/** Limits for one run after the language's factors. Used by the judge and the problem page. */
export function effectiveLimits(
	s: Pick<Settings, 'timeLimitMs' | 'memoryLimitMb'>,
	lang: { timeFactor: number; memoryFactor: number }
) {
	return {
		timeLimitMs: Math.round(s.timeLimitMs * lang.timeFactor),
		memoryLimitMb: Math.round(s.memoryLimitMb * lang.memoryFactor)
	};
}
