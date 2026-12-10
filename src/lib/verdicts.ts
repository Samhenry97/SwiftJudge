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
