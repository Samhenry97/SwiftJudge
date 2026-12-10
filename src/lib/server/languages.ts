/** Language profiles (PLAN.md section 4.2). */
import { asc } from 'drizzle-orm';
import type { Db } from './db/index.ts';
import { languages } from './db/schema.ts';

export type Language = typeof languages.$inferSelect;

export const listLanguages = (db: Db) =>
	db.select().from(languages).orderBy(asc(languages.ord), asc(languages.name));

/** Languages teams can use in a contest: on site-wide and not turned off by the contest. */
export const contestLanguages = (all: Language[], disabled: string[]) =>
	all.filter((l) => l.enabled && !disabled.includes(l.id));

/** A map from file extension to language ID, for package checkers and uploads. */
export function extensionMap(all: Language[]) {
	const map = new Map<string, string>();
	for (const l of all) for (const e of l.extensions) if (!map.has(e)) map.set(e, l.id);
	return (ext: string) => map.get(ext.toLowerCase()) ?? null;
}

/** Splits a command line into argv on spaces. Quotes keep spaces inside an argument. */
export function splitCommand(line: string): string[] {
	const out: string[] = [];
	const re = /"([^"]*)"|'([^']*)'|(\S+)/g;
	for (const m of line.matchAll(re)) out.push(m[1] ?? m[2] ?? m[3]);
	return out;
}

/** The reverse of splitCommand, for the editor. */
export const joinCommand = (argv: string[] | null) =>
	(argv ?? []).map((a) => (/\s/.test(a) || a === '' ? `"${a}"` : a)).join(' ');

export type LanguageInput = Omit<Language, 'createdAt'>;

/** Checks the editor's fields. Returns the row to save, or an error message. */
export function checkLanguage(f: {
	id: string;
	name: string;
	version: string;
	sourceName: string;
	extensions: string;
	compileCmd: string;
	runCmd: string;
	timeFactor: string;
	memoryFactor: string;
	maxProcesses: string;
	editorMode: string;
	notes: string;
	enabled: boolean;
	ord: string;
}): LanguageInput | string {
	const id = f.id.trim().toLowerCase();
	if (!/^[a-z0-9_+-]{1,32}$/.test(id))
		return 'Use up to 32 lowercase letters, numbers, dashes or underscores for the ID.';
	const name = f.name.trim();
	if (!name || name.length > 60) return 'Give the language a name of up to 60 characters.';
	const sourceName = f.sourceName.trim();
	if (!/^[A-Za-z0-9_.-]{1,64}$/.test(sourceName) || sourceName.startsWith('.'))
		return 'The source file name can only use letters, numbers, dots, dashes and underscores.';
	const extensions = [
		...new Set(
			f.extensions
				.split(/[\s,]+/)
				.map((e) => e.replace(/^\./, '').toLowerCase())
				.filter(Boolean)
		)
	];
	if (!extensions.length || extensions.some((e) => !/^[a-z0-9]{1,10}$/.test(e)))
		return 'List at least one file extension, like "cpp" or "py".';
	const runCmd = splitCommand(f.runCmd);
	if (!runCmd.length) return 'Enter a run command.';
	const compileCmd = f.compileCmd.trim() ? splitCommand(f.compileCmd) : null;
	const timeFactor = Number(f.timeFactor);
	const memoryFactor = Number(f.memoryFactor);
	if (!(timeFactor >= 0.5 && timeFactor <= 10)) return 'Set the time factor between 0.5 and 10.';
	if (!(memoryFactor >= 0.5 && memoryFactor <= 10))
		return 'Set the memory factor between 0.5 and 10.';
	const maxProcesses = Number(f.maxProcesses);
	if (!Number.isInteger(maxProcesses) || maxProcesses < 1 || maxProcesses > 256)
		return 'Set the process limit between 1 and 256.';
	const ord = Number(f.ord) || 0;
	return {
		id,
		name,
		version: f.version.trim().slice(0, 200),
		sourceName,
		extensions,
		compileCmd,
		runCmd,
		timeFactor,
		memoryFactor,
		maxProcesses,
		editorMode: f.editorMode.trim().slice(0, 30) || 'plain',
		notes: f.notes.trim().slice(0, 500),
		enabled: f.enabled,
		ord
	};
}
