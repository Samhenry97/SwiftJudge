/** Saving an imported package and building an export, with R2. */
import { error } from '@sveltejs/kit';
import { and, eq } from 'drizzle-orm';
import type { Db } from './db/index.ts';
import { problemVersions, type ProblemPrograms, type ProgramRef } from './db/schema.ts';
import { getBlob, putBlob } from './blobs.ts';
import { buildPackage, type ParsedPackage } from './packages.ts';
import {
	getFiles,
	getTests,
	replaceTests,
	samplesFirst,
	writableVersion,
	type NewFile,
	type NewTest,
	type Problem,
	type ProblemVersion,
	chunks,
	actorId,
	addToContestRow,
	contestProblemList,
	freeProblemSlug,
	insertProblem,
	newProblemId,
	nextSlot,
	runBatch
} from './problems.ts';
import { activityRow } from './activity.ts';
import { listSolutions, solutionWrites, type NewSolution } from './solutions.ts';
import { slugify } from '../usernames.ts';
import { problemFiles } from './db/schema.ts';
import { SYSTEM_DEFAULTS, parseProblemSettings, resolveSettings } from '../settings.ts';
import type { Viewer } from './session.ts';

/** Runs `fn` over `items`, `limit` at a time. */
async function pool<T, R>(items: T[], limit: number, fn: (item: T) => Promise<R>): Promise<R[]> {
	const out: R[] = new Array(items.length);
	let next = 0;
	await Promise.all(
		Array.from({ length: Math.min(limit, items.length) }, async () => {
			while (next < items.length) {
				const i = next++;
				out[i] = await fn(items[i]);
			}
		})
	);
	return out;
}

export type StoredPackage = {
	title: string;
	statementMd: string;
	kind: ParsedPackage['kind'];
	settings: object;
	programs: ProblemPrograms;
	tests: NewTest[];
	files: NewFile[];
	solutions: NewSolution[];
};

/** Uploads a parsed package's files to R2 and returns rows ready to insert. */
export async function storePackage(p: ParsedPackage): Promise<StoredPackage> {
	const tests = await pool(p.tests, 8, async (t) => {
		const [i, a, x] = await Promise.all([
			putBlob(t.input, 'text/plain'),
			putBlob(t.answer, 'text/plain'),
			t.interaction ? putBlob(t.interaction, 'text/plain') : null
		]);
		return {
			name: t.name,
			isSample: t.isSample,
			inputHash: i.hash,
			answerHash: a.hash,
			inputSize: i.size,
			answerSize: a.size,
			interactionHash: x?.hash ?? null
		};
	});
	const files = await pool(p.files, 8, async (f) => {
		const b = await putBlob(f.bytes, f.contentType);
		return { name: f.name, kind: f.kind, hash: b.hash, size: b.size, contentType: f.contentType };
	});
	const solutions = await pool(p.solutions, 8, async (x) => {
		const b = await putBlob(x.bytes, 'text/plain');
		return {
			name: x.name,
			languageId: x.languageId,
			expected: x.expected,
			sourceHash: b.hash,
			sourceSize: b.size
		};
	});
	const programs: ProblemPrograms = {};
	if (p.program) {
		const main = await putBlob(p.program.main.bytes, 'text/plain');
		const extraFiles = await pool(p.program.extras, 8, async (x) => ({
			name: x.name,
			hash: (await putBlob(x.bytes)).hash
		}));
		const ref: ProgramRef = {
			hash: main.hash,
			languageId: p.program.languageId,
			fileName: p.program.main.name,
			...(extraFiles.length ? { extraFiles } : {})
		};
		programs[p.program.role] = ref;
	}
	return {
		title: p.title,
		statementMd: p.statementMd,
		kind: p.kind,
		settings: parseProblemSettings(p.settings).value,
		programs,
		tests: samplesFirst(tests),
		files,
		solutions
	};
}

/** Replaces an existing problem's content with a package, in a new version if needed. */
export async function importIntoProblem(
	db: Db,
	viewer: Viewer,
	problem: Problem,
	s: StoredPackage
) {
	const { version, created } = await writableVersion(db, viewer, problem);
	await runBatch(db, [
		db
			.update(problemVersions)
			.set({
				title: s.title,
				statementMd: s.statementMd,
				kind: s.kind,
				settings: s.settings,
				programs: s.programs,
				updatedAt: Date.now()
			})
			.where(and(eq(problemVersions.problemId, problem.id), eq(problemVersions.version, version))),
		...replaceTests(db, problem.id, version, s.tests),
		db
			.delete(problemFiles)
			.where(and(eq(problemFiles.problemId, problem.id), eq(problemFiles.version, version))),
		...chunks(
			problemFiles,
			s.files.map((f) => ({ ...f, problemId: problem.id, version }))
		).map((c) => db.insert(problemFiles).values(c)),
		// Solutions belong to the problem, not the version. The package's replace any with the
		// same name and leave the rest.
		...solutionWrites(
			db,
			problem.id,
			actorId(viewer),
			s.solutions,
			s.solutions.map((x) => x.name)
		)
	]);
	return { version, created };
}

/** A package zip of one version. */
export async function exportVersion(db: Db, problem: Problem, v: ProblemVersion) {
	const [tests, files, solutions] = await Promise.all([
		getTests(db, problem.id, v.version),
		getFiles(db, problem.id, v.version),
		listSolutions(db, problem.id)
	]);
	const settings = resolveSettings(SYSTEM_DEFAULTS, null, v.settings);
	return buildPackage(
		{
			title: v.title,
			statementMd: v.statementMd,
			kind: v.kind,
			settings,
			programs: v.programs,
			tests,
			files,
			solutions
		},
		async (hash) => {
			const o = await getBlob(hash);
			if (!o) error(500, 'A file for this problem is missing from storage.');
			return new Uint8Array(await o.arrayBuffer());
		}
	);
}

/**
 * Creates a problem from a title or a stored package, optionally adding it to a contest. The
 * caller checks that the viewer may do this.
 */
export async function createProblem(
	db: Db,
	viewer: Viewer,
	content: StoredPackage,
	opts: { slug?: string; contestId?: string | null; imported: boolean }
): Promise<{ id: string; slug: string }> {
	const id = newProblemId();
	const slug = await freeProblemSlug(db, opts.slug || slugify(content.title).replace(/\./g, '-'));
	const extra = [];
	if (opts.contestId) {
		const used = await contestProblemList(db, opts.contestId);
		extra.push(addToContestRow(db, opts.contestId, id, 1, nextSlot(used)));
	}
	await runBatch(db, [
		...insertProblem(db, { id, slug, createdBy: actorId(viewer), ...content }),
		...solutionWrites(db, id, actorId(viewer), content.solutions),
		...extra,
		activityRow(db, viewer, {
			contestId: opts.contestId ?? null,
			action: opts.imported ? 'problem.imported' : 'problem.created',
			target: slug
		})
	]);
	return { id, slug };
}

export const emptyProblem = (title: string): StoredPackage => ({
	title,
	statementMd: '',
	kind: 'standard',
	settings: {},
	programs: {},
	tests: [],
	files: [],
	solutions: []
});
