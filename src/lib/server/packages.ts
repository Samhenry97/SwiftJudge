/**
 * Kattis/ICPC problem packages (PLAN.md section 6): import from a zip and export to one.
 *
 * Reads both the legacy layout (`problem_statement/`, `output_validators/`, `.timelimit`) and the
 * 2023-07 one (`statement/`, `output_validator/`, `limits.time_limit`). Exports the legacy layout
 * plus `limits.time_limit`, which both kinds of tools read.
 */
import { strFromU8, strToU8, unzipSync, zipSync, type Zippable } from 'fflate';
import { parse as parseYaml, stringify as stringifyYaml } from 'yaml';
import type { ProblemKind, ProblemPrograms } from './db/schema.ts';
import { latexToMarkdown } from './statement.ts';
import type { ProblemOverrides } from '../settings.ts';
import {
	isExpectedVerdict,
	MAX_SOLUTION_BYTES,
	SOLUTION_FOLDERS,
	verdictForFolder,
	type ExpectedVerdict
} from '../solutions.ts';

export const MAX_PACKAGE_BYTES = 40_000_000;
export const MAX_UNPACKED_BYTES = 80_000_000;

export type PackageFile = { name: string; bytes: Uint8Array<ArrayBuffer> };
export type ParsedProgram = {
	role: 'checker' | 'interactor';
	languageId: string;
	main: PackageFile;
	extras: PackageFile[];
};
export type ParsedSolution = {
	name: string;
	languageId: string;
	expected: ExpectedVerdict;
	bytes: Uint8Array<ArrayBuffer>;
};
export type ParsedPackage = {
	title: string;
	statementMd: string;
	kind: ProblemKind;
	settings: ProblemOverrides;
	tests: {
		name: string;
		isSample: boolean;
		input: PackageFile['bytes'];
		answer: PackageFile['bytes'];
		/** Interactive samples: the exchange to show teams. */
		interaction?: PackageFile['bytes'];
	}[];
	files: {
		name: string;
		kind: 'image' | 'attachment';
		bytes: PackageFile['bytes'];
		contentType: string;
	}[];
	program: ParsedProgram | null;
	/** From `submissions/<verdict folder>/`, for staff to test the problem with. */
	solutions: ParsedSolution[];
	warnings: string[];
};

const IMAGE_TYPES: Record<string, string> = {
	png: 'image/png',
	jpg: 'image/jpeg',
	jpeg: 'image/jpeg',
	gif: 'image/gif',
	svg: 'image/svg+xml',
	webp: 'image/webp'
};

export const contentTypeFor = (name: string) =>
	IMAGE_TYPES[name.split('.').pop()?.toLowerCase() ?? ''] ?? 'application/octet-stream';

export const isImageName = (name: string) => contentTypeFor(name).startsWith('image/');

/** Sorts names the way people expect: "2" before "10". */
export const naturalCompare = (a: string, b: string) =>
	a.localeCompare(b, 'en', { numeric: true, sensitivity: 'base' });

function unzip(zip: Uint8Array): Map<string, Uint8Array<ArrayBuffer>> {
	let total = 0;
	const raw = unzipSync(zip, {
		filter(f) {
			if (f.name.endsWith('/') || f.name.includes('__MACOSX') || /(^|\/)\.DS_Store$/.test(f.name))
				return false;
			total += f.originalSize;
			if (total > MAX_UNPACKED_BYTES) throw new Error('too big');
			return true;
		}
	});
	const names = Object.keys(raw);
	// Many zips wrap everything in one folder. Strip it.
	const first = names[0]?.split('/')[0];
	const wrapped =
		names.length > 0 &&
		names.every((n) => n.startsWith(first + '/')) &&
		!names.includes('problem.yaml');
	const out = new Map<string, Uint8Array<ArrayBuffer>>();
	for (const n of names) {
		if (n.split('/').includes('..')) continue;
		out.set(wrapped ? n.slice(first.length + 1) : n, raw[n] as Uint8Array<ArrayBuffer>);
	}
	return out;
}

function parseFlags(flags: string, warnings: string[]): ProblemOverrides['comparison'] {
	const out: NonNullable<ProblemOverrides['comparison']> = {};
	const parts = flags.trim().split(/\s+/).filter(Boolean);
	for (let i = 0; i < parts.length; i++) {
		const f = parts[i];
		const n = Number(parts[i + 1]);
		if (f === 'float_tolerance') {
			out.floatAbs = n;
			out.floatRel = n;
			i++;
		} else if (f === 'float_absolute_tolerance') {
			out.floatAbs = n;
			i++;
		} else if (f === 'float_relative_tolerance') {
			out.floatRel = n;
			i++;
		} else if (f === 'space_change_sensitive' || f === 'case_sensitive') {
			if (f === 'space_change_sensitive') out.lenientWhitespace = false;
		} else warnings.push(`Ignored the validator flag "${f}".`);
	}
	return out;
}

/**
 * Reads a package zip. `languageFor` maps a file extension to a language ID, for custom checkers.
 * Throws an Error with a message for the user if the package can't be used.
 */
export function parsePackage(
	zip: Uint8Array,
	languageFor: (ext: string) => string | null
): ParsedPackage {
	let files: Map<string, Uint8Array<ArrayBuffer>>;
	try {
		files = unzip(zip);
	} catch (e) {
		if (e instanceof Error && e.message === 'too big')
			throw new Error('That package unpacks to more than 80 MB.');
		throw new Error("That file isn't a zip we can read.");
	}
	const warnings: string[] = [];
	const text = (name: string) => (files.has(name) ? strFromU8(files.get(name)!) : null);

	// problem.yaml
	let meta: Record<string, unknown> = {};
	const yamlText = text('problem.yaml');
	if (yamlText === null) warnings.push('No problem.yaml, so the limits are the defaults.');
	else {
		try {
			const y = parseYaml(yamlText);
			if (y && typeof y === 'object') meta = y as Record<string, unknown>;
		} catch {
			throw new Error("problem.yaml isn't valid YAML.");
		}
	}
	const settings: ProblemOverrides = {};
	const limits = (meta.limits ?? {}) as Record<string, unknown>;
	const timeSec =
		typeof limits.time_limit === 'number'
			? limits.time_limit
			: Number(text('.timelimit')?.trim() ?? NaN);
	if (Number.isFinite(timeSec) && timeSec > 0) {
		settings.timeLimitMs = Math.min(60_000, Math.max(100, Math.round(timeSec * 1000)));
	}
	if (typeof limits.memory === 'number') settings.memoryLimitMb = Math.round(limits.memory);
	if (typeof limits.output === 'number') settings.outputLimitKb = Math.round(limits.output * 1024);

	const validation = String(meta.validation ?? '');
	const type = String(meta.type ?? '');
	const interactive = validation.includes('interactive') || type.includes('interactive');
	const custom = validation.startsWith('custom') || interactive;
	const flags = meta.validator_flags ?? (meta.validation as Record<string, unknown>)?.flags;
	if (typeof flags === 'string' && flags.trim()) settings.comparison = parseFlags(flags, warnings);
	const kind: ProblemKind = interactive ? 'interactive' : 'standard';

	// Title and statement
	const names = [...files.keys()];
	const statementDir = names.some((n) => n.startsWith('statement/'))
		? 'statement/'
		: 'problem_statement/';
	const pick = (exts: string[]) => {
		for (const ext of exts) {
			for (const lang of ['en.', '']) {
				const n = `${statementDir}problem.${lang}${ext}`;
				if (files.has(n)) return n;
			}
		}
		return names.find(
			(n) => n.startsWith(statementDir + 'problem.') && exts.some((e) => n.endsWith('.' + e))
		);
	};
	const mdName = pick(['md']);
	const texName = mdName ? undefined : pick(['tex']);
	let statementMd = '';
	if (mdName) statementMd = text(mdName)!;
	else if (texName) {
		statementMd = latexToMarkdown(text(texName)!);
		warnings.push('Converted the LaTeX statement to Markdown. Check it over in the editor.');
	} else warnings.push('No statement found.');

	let title = '';
	if (typeof meta.name === 'string') title = meta.name;
	else if (meta.name && typeof meta.name === 'object') {
		const n = meta.name as Record<string, unknown>;
		title = String(n.en ?? Object.values(n)[0] ?? '');
	}
	if (!title && texName) title = /\\problemname\{([^}]*)\}/.exec(text(texName)!)?.[1] ?? '';
	if (!title) title = 'Untitled problem';
	title = title.trim().slice(0, 200);

	const out: ParsedPackage['files'] = [];
	for (const n of names) {
		if (n.startsWith(statementDir) && isImageName(n)) {
			out.push({
				name: n.slice(statementDir.length),
				kind: 'image',
				bytes: files.get(n)!,
				contentType: contentTypeFor(n)
			});
		} else if (n.startsWith('attachments/') && n.length > 12) {
			out.push({
				name: n.slice(12),
				kind: 'attachment',
				bytes: files.get(n)!,
				contentType: contentTypeFor(n)
			});
		}
	}

	// Tests
	const tests: ParsedPackage['tests'] = [];
	for (const group of ['sample', 'secret'] as const) {
		const inputs = names
			.filter((n) => n.startsWith(`data/${group}/`) && n.endsWith('.in'))
			.sort(naturalCompare);
		for (const inName of inputs) {
			const base = inName.slice(0, -3);
			const answer = files.get(base + '.ans');
			if (!answer) {
				warnings.push(`Skipped ${inName}, which has no .ans file.`);
				continue;
			}
			const interaction = interactive ? files.get(base + '.interaction') : undefined;
			tests.push({
				name: base.slice(5),
				isSample: group === 'sample',
				input: files.get(inName)!,
				answer,
				...(interaction ? { interaction } : {})
			});
		}
	}
	if (interactive && !tests.length && names.some((n) => n.endsWith('.interaction'))) {
		warnings.push(
			'Found .interaction files with no .in and .ans next to them. Each sample needs both.'
		);
	}
	if (!tests.length) warnings.push('No tests found.');

	// Checker or interactor
	let program: ParsedProgram | null = null;
	if (custom) {
		const dirs = ['output_validators/', 'output_validator/', 'input_output_validators/'];
		const vfiles = names.filter((n) => dirs.some((d) => n.startsWith(d)));
		const sources = vfiles.filter((n) => languageFor(n.split('.').pop() ?? '') !== null);
		const main =
			sources.find((n) =>
				/(^|\/)(validate|validator|checker|check|interactor|main)\.\w+$/.test(n)
			) ?? sources[0];
		if (!main) {
			warnings.push(
				interactive
					? 'No interactor source found. Add one in the editor.'
					: 'No checker source found. Add one in the editor.'
			);
		} else {
			const dir = main.slice(0, main.lastIndexOf('/') + 1);
			program = {
				role: interactive ? 'interactor' : 'checker',
				languageId: languageFor(main.split('.').pop()!)!,
				main: { name: main.slice(dir.length), bytes: files.get(main)! },
				extras: vfiles
					.filter((n) => n !== main && n.startsWith(dir) && !n.slice(dir.length).includes('/'))
					.map((n) => ({ name: n.slice(dir.length), bytes: files.get(n)! }))
			};
		}
	}

	// Solutions: one file each, directly inside a verdict folder.
	const solutions: ParsedSolution[] = [];
	const skipped: string[] = [];
	const seen = new Set<string>();
	for (const n of names.filter((n) => n.startsWith('submissions/')).sort(naturalCompare)) {
		const parts = n.split('/');
		const expected = parts.length === 3 ? verdictForFolder(parts[1]) : null;
		const languageId = languageFor(parts[2]?.split('.').pop() ?? '');
		const bytes = files.get(n)!;
		if (!expected || !languageId || bytes.length > MAX_SOLUTION_BYTES || seen.has(parts[2])) {
			skipped.push(n.slice(12));
			continue;
		}
		seen.add(parts[2]);
		solutions.push({ name: parts[2], languageId, expected, bytes });
	}
	if (skipped.length) {
		warnings.push(
			`Skipped ${skipped.length} file${skipped.length === 1 ? '' : 's'} in submissions/ that aren't single-file solutions in a known language and verdict folder: ${skipped.slice(0, 5).join(', ')}${skipped.length > 5 ? ' and more' : ''}.`
		);
	}

	return { title, statementMd, kind, settings, tests, files: out, program, solutions, warnings };
}

export type ExportInput = {
	title: string;
	statementMd: string;
	kind: ProblemKind;
	settings: {
		timeLimitMs: number;
		memoryLimitMb: number;
		outputLimitKb: number;
		comparison: { lenientWhitespace: boolean; floatAbs: number | null; floatRel: number | null };
	};
	programs: ProblemPrograms;
	tests: {
		name: string;
		isSample: boolean;
		inputHash: string;
		answerHash: string;
		interactionHash?: string | null;
	}[];
	files: { name: string; kind: 'image' | 'attachment'; hash: string }[];
	solutions?: { name: string; expected: string; sourceHash: string }[];
};

/** Builds a package zip. `read` fetches a blob's bytes by hash. */
export async function buildPackage(
	p: ExportInput,
	read: (hash: string) => Promise<Uint8Array>
): Promise<Uint8Array> {
	const zip: Zippable = {};
	const flags: string[] = [];
	const c = p.settings.comparison;
	if (c.floatAbs !== null) flags.push(`float_absolute_tolerance ${c.floatAbs}`);
	if (c.floatRel !== null) flags.push(`float_relative_tolerance ${c.floatRel}`);
	if (!c.lenientWhitespace) flags.push('space_change_sensitive');

	const meta: Record<string, unknown> = {
		name: p.title,
		limits: {
			time_limit: p.settings.timeLimitMs / 1000,
			memory: p.settings.memoryLimitMb,
			output: Math.max(1, Math.round(p.settings.outputLimitKb / 1024))
		}
	};
	if (p.kind === 'interactive') meta.validation = 'custom interactive';
	else if (p.programs.checker) meta.validation = 'custom';
	if (flags.length) meta.validator_flags = flags.join(' ');
	zip['problem.yaml'] = strToU8(stringifyYaml(meta));
	zip['.timelimit'] = strToU8(String(p.settings.timeLimitMs / 1000));
	zip['problem_statement/problem.en.md'] = strToU8(p.statementMd);

	for (const f of p.files) {
		const dir = f.kind === 'image' ? 'problem_statement/' : 'attachments/';
		zip[dir + f.name] = await read(f.hash);
	}
	const used = new Set<string>();
	for (const [i, t] of p.tests.entries()) {
		let name = t.name.replace(/^\/+|\.\.+/g, '') || `${t.isSample ? 'sample' : 'secret'}/${i + 1}`;
		if (!name.startsWith(t.isSample ? 'sample/' : 'secret/')) {
			name = `${t.isSample ? 'sample' : 'secret'}/${name.split('/').pop()}`;
		}
		while (used.has(name)) name += '-' + (i + 1);
		used.add(name);
		zip[`data/${name}.in`] = await read(t.inputHash);
		zip[`data/${name}.ans`] = await read(t.answerHash);
		if (t.interactionHash) zip[`data/${name}.interaction`] = await read(t.interactionHash);
	}
	const prog = p.programs.interactor ?? p.programs.checker;
	if (prog) {
		const dir = `output_validators/${p.programs.interactor ? 'interactor' : 'checker'}/`;
		zip[dir + prog.fileName] = await read(prog.hash);
		for (const x of prog.extraFiles ?? []) zip[dir + x.name] = await read(x.hash);
	}
	for (const sol of p.solutions ?? []) {
		if (!isExpectedVerdict(sol.expected)) continue;
		zip[`submissions/${SOLUTION_FOLDERS[sol.expected]}/${sol.name}`] = await read(sol.sourceHash);
	}
	return zipSync(zip, { level: 6 });
}
