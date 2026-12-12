/**
 * Solutions kept with a problem, and the verdict each should get. The folder names follow the
 * Kattis package format's `submissions/` directory. Safe to import in the browser.
 */
import { MAX_SOURCE_KB } from './settings.ts';
import type { Verdict } from './verdicts.ts';

/** Package folder for each expected verdict. */
export const SOLUTION_FOLDERS = {
	AC: 'accepted',
	WA: 'wrong_answer',
	PE: 'presentation_error',
	TLE: 'time_limit_exceeded',
	MLE: 'memory_limit_exceeded',
	OLE: 'output_limit_exceeded',
	RE: 'run_time_error',
	CE: 'compile_error'
} as const satisfies Partial<Record<Verdict, string>>;

export type ExpectedVerdict = keyof typeof SOLUTION_FOLDERS;

export const EXPECTED_VERDICTS = Object.keys(SOLUTION_FOLDERS) as ExpectedVerdict[];

export const isExpectedVerdict = (v: unknown): v is ExpectedVerdict =>
	typeof v === 'string' && v in SOLUTION_FOLDERS;

/** The expected verdict for a package folder, like "wrong_answer", or null if it isn't one. */
export function verdictForFolder(folder: string): ExpectedVerdict | null {
	for (const [v, f] of Object.entries(SOLUTION_FOLDERS))
		if (f === folder) return v as ExpectedVerdict;
	return null;
}

/** As big as any contest lets a source file be. */
export const MAX_SOLUTION_BYTES = MAX_SOURCE_KB * 1024;
