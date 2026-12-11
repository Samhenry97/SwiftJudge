/** Verdict codes (PLAN.md section 4.3). Safe to import in the browser. */

export const VERDICTS = ['AC', 'WA', 'PE', 'TLE', 'MLE', 'OLE', 'RE', 'CE', 'JE'] as const;
export type Verdict = (typeof VERDICTS)[number];

export const VERDICT_NAMES: Record<Verdict, string> = {
	AC: 'Accepted',
	WA: 'Wrong Answer',
	PE: 'Presentation Error',
	TLE: 'Time Limit Exceeded',
	MLE: 'Memory Limit Exceeded',
	OLE: 'Output Limit Exceeded',
	RE: 'Runtime Error',
	CE: 'Compile Error',
	JE: 'Judging Error'
};

/** Verdicts whose publishing a contest or problem can set to auto or hold. Judging Error always holds. */
export const PUBLISHABLE_VERDICTS = ['AC', 'WA', 'PE', 'TLE', 'MLE', 'OLE', 'RE', 'CE'] as const;
export type PublishableVerdict = (typeof PUBLISHABLE_VERDICTS)[number];

export const isVerdict = (v: unknown): v is Verdict =>
	typeof v === 'string' && (VERDICTS as readonly string[]).includes(v);

/** Short plain words for tags and lists, for people who don't know the codes. */
export const VERDICT_LABELS: Record<Verdict, string> = {
	AC: 'Accepted',
	WA: 'Wrong answer',
	PE: 'Formatting',
	TLE: 'Too slow',
	MLE: 'Too much memory',
	OLE: 'Too much output',
	RE: 'Crashed',
	CE: "Didn't compile",
	JE: 'Judging error'
};

/** A one-character mark for each verdict, so colour is never the only signal. */
export const VERDICT_MARKS: Record<Verdict, string> = {
	AC: '✓',
	WA: '✗',
	PE: '≈',
	TLE: '⏱',
	MLE: '▲',
	OLE: '▲',
	RE: '!',
	CE: '!',
	JE: '?'
};

/**
 * Where a submission first failed, as its owner may see it: a sample by number, or a hidden test
 * with no number. Staff see the test's number.
 */
export type FailedAt = { sample: number } | { test: number } | 'hidden' | null;

const where = (f: FailedAt) =>
	!f
		? ''
		: f === 'hidden'
			? ' on a hidden test'
			: 'sample' in f
				? ` on sample ${f.sample}`
				: ` on test ${f.test}`;

/** The sentence under a verdict's headline on the result card. */
export function verdictLine(
	v: Verdict,
	o: { failedAt: FailedAt; timeMs: number | null; memoryKb: number | null }
): string {
	const at = where(o.failedAt);
	switch (v) {
		case 'AC': {
			if (o.timeMs === null) return 'Your code passed every test.';
			const mb = Math.max(1, Math.round((o.memoryKb ?? 0) / 1024));
			return `Your code passed every test, in at most ${(o.timeMs / 1000).toFixed(2)} s and ${mb} MB.`;
		}
		case 'WA':
			return `Your output didn't match the answer${at}.`;
		case 'PE':
			return `The answers look right, but the spacing or extra text is off${at}.`;
		case 'TLE':
			return `Your program ran out of time${at}.`;
		case 'MLE':
			return `Your program went over the memory limit${at}.`;
		case 'OLE':
			return `Your program printed more than the output limit${at}.`;
		case 'RE':
			return `Your program crashed or exited with an error${at}.`;
		case 'CE':
			return "Open the submission to see the compiler's message.";
		case 'JE':
			return 'Something went wrong on our side. A judge will look at it.';
	}
}
