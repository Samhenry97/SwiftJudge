/** A problem's own programs (checker, interactor, test box program) as the judge agent sees them. */
import type { languages, ProblemKind, ProblemPrograms, ProgramRef } from '../db/schema.ts';
import type { AgentProgram } from './protocol.ts';

type Language = typeof languages.$inferSelect;

/** The programs a kind of problem runs when judging, by role. */
export function judgingPrograms(kind: ProblemKind, programs: ProblemPrograms) {
	return kind === 'interactive'
		? { interactor: programs.interactor }
		: { checker: programs.checker };
}

/** Language ids the problem's programs need, to load with the submission's. */
export const programLanguages = (programs: ProblemPrograms) =>
	[programs.checker, programs.interactor, programs.testbox]
		.filter((p): p is ProgramRef => !!p)
		.map((p) => p.languageId);

/** The agent's view of a program, plus the cached files it reads. An error string if it can't run. */
export function agentProgram(
	ref: ProgramRef,
	langs: Language[],
	what: string
): { program: AgentProgram; files: string[] } | { error: string } {
	const lang = langs.find((l) => l.id === ref.languageId);
	if (!lang) return { error: `The ${what}'s language ${ref.languageId} is missing.` };
	return {
		program: {
			// Saved under the language's own file name, since its commands name that file (main.py,
			// Main.java), whatever the program was called when it was uploaded.
			sourceName: lang.sourceName,
			sourceHash: ref.hash,
			extraFiles: ref.extraFiles ?? [],
			compileCmd: lang.compileCmd,
			runCmd: lang.runCmd,
			maxProcesses: Math.max(lang.maxProcesses, 1)
		},
		files: [ref.hash, ...(ref.extraFiles ?? []).map((f) => f.hash)]
	};
}
