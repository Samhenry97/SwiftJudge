/**
 * Reads the settings editor's form into overrides. An empty field means "inherit", so only the
 * values someone actually set are stored.
 */
import { PUBLISHABLE_VERDICTS, VERDICTS } from '../verdicts.ts';
import {
	parseContestSettings,
	parseProblemSettings,
	type ContestOverrides,
	type ProblemOverrides
} from '../settings.ts';

type Level = 'contest' | 'problem';

const str = (form: FormData, key: string) => {
	const v = form.get(key);
	return typeof v === 'string' ? v.trim() : '';
};

/** A number, undefined for an empty field, or NaN for junk (which the parser then rejects). */
const numOf = (form: FormData, key: string, scale = 1) => {
	const v = str(form, key);
	if (!v) return undefined;
	const n = Number(v);
	return Number.isFinite(n) ? Math.round(n * scale * 1e6) / 1e6 : NaN;
};
const intOf = (form: FormData, key: string, scale = 1) => {
	const n = numOf(form, key, scale);
	return n === undefined || Number.isNaN(n) ? n : Math.round(n);
};
const boolOf = (form: FormData, key: string) => {
	const v = str(form, key);
	return v === 'yes' ? true : v === 'no' ? false : undefined;
};
/** For warm counts: empty inherits, "all" keeps the whole pool warm. */
const warmOf = (form: FormData, key: string) =>
	str(form, key).toLowerCase() === 'all' ? null : intOf(form, key);
/** For float tolerances: empty inherits, "off" means exact comparison. */
const tolOf = (form: FormData, key: string) => {
	const v = str(form, key).toLowerCase();
	if (!v) return undefined;
	if (v === 'off') return null;
	const n = Number(v);
	return Number.isFinite(n) ? n : NaN;
};

const prune = (o: Record<string, unknown>) => {
	for (const [k, v] of Object.entries(o)) {
		if (v === undefined) delete o[k];
		else if (v && typeof v === 'object' && !Array.isArray(v)) {
			prune(v as Record<string, unknown>);
			if (!Object.keys(v).length) delete o[k];
		}
	}
	return o;
};

function problemPart(form: FormData) {
	const publish: Record<string, string> = {};
	for (const v of PUBLISHABLE_VERDICTS) {
		const x = str(form, `publish.${v}`);
		if (x === 'auto' || x === 'hold') publish[v] = x;
	}
	return {
		timeLimitMs: intOf(form, 'timeLimit', 1000),
		timeLimitMode: str(form, 'timeLimitMode') || undefined,
		memoryLimitMb: intOf(form, 'memoryLimitMb'),
		outputLimitKb: intOf(form, 'outputLimitMb', 1024),
		publish,
		comparison: {
			lenientWhitespace: boolOf(form, 'lenientWhitespace'),
			floatAbs: tolOf(form, 'floatAbs'),
			floatRel: tolOf(form, 'floatRel')
		},
		sampleTieBreaker: boolOf(form, 'sampleTieBreaker'),
		points: intOf(form, 'points'),
		testbox: {
			queryCap: str(form, 'queryCap').toLowerCase() === 'none' ? null : intOf(form, 'queryCap'),
			queryPenaltyMinutes: intOf(form, 'queryPenaltyMinutes')
		}
	};
}

export function problemSettingsFromForm(form: FormData): {
	value: ProblemOverrides;
	errors: string[];
} {
	return parseProblemSettings(prune(problemPart(form)));
}

export function contestSettingsFromForm(
	form: FormData,
	languageIds: string[]
): { value: ContestOverrides; errors: string[] } {
	const rate = (k: string) => ({
		count: intOf(form, `${k}.count`),
		seconds: intOf(form, `${k}.seconds`)
	});
	const raw: Record<string, unknown> = {
		...problemPart(form),
		penaltyMinutes: intOf(form, 'penaltyMinutes'),
		attemptVerdicts:
			str(form, 'attemptVerdicts.custom') === 'yes'
				? VERDICTS.filter((v) => form.get(`attempt.${v}`) === 'on')
				: undefined,
		rateLimits: {
			submissions: rate('submissions'),
			sampleRuns: rate('sampleRuns'),
			testboxQueries: rate('testboxQueries'),
			clarifications: rate('clarifications'),
			sourceKb: intOf(form, 'sourceKb')
		},
		showTags: boolOf(form, 'showTags'),
		maskNames: boolOf(form, 'maskNames'),
		unmaskOnUnfreeze: boolOf(form, 'unmaskOnUnfreeze'),
		showUnofficial: boolOf(form, 'showUnofficial'),
		balloonsDuringFreeze: boolOf(form, 'balloonsDuringFreeze'),
		projectorTheme: str(form, 'projectorTheme') || undefined,
		pools: { judge: intOf(form, 'pools.judge'), box: intOf(form, 'pools.box') },
		warm: {
			judge: warmOf(form, 'warm.judge'),
			box: warmOf(form, 'warm.box'),
			leadMinutes: intOf(form, 'warm.leadMinutes')
		},
		disabledLanguages: languageIds.filter((id) => form.get(`lang.${id}`) !== 'on')
	};
	// A rate needs both halves. Half-filled ones are reported, empty ones inherit.
	const errors: string[] = [];
	const limits = raw.rateLimits as Record<string, unknown>;
	for (const k of ['submissions', 'sampleRuns', 'testboxQueries', 'clarifications']) {
		const r = limits[k] as { count?: number; seconds?: number };
		if (r.count === undefined && r.seconds === undefined) delete limits[k];
		else if (r.count === undefined || r.seconds === undefined) {
			errors.push('Fill in both the count and the seconds for a rate limit, or leave both empty.');
			delete limits[k];
		}
	}
	const parsed = parseContestSettings(prune(raw));
	if (!(raw.disabledLanguages as string[]).length) delete parsed.value.disabledLanguages;
	return { value: parsed.value, errors: [...errors, ...parsed.errors] };
}
