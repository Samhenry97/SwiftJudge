import { fail } from '@sveltejs/kit';
import { and, eq } from 'drizzle-orm';
import { problemFiles, problemVersions, type ProblemPrograms } from '#lib/server/db/schema.ts';
import { putBlob } from '#lib/server/blobs.ts';
import {
	getFiles,
	getVersion,
	loadProblem,
	runBatch,
	touchVersion,
	writableVersion
} from '#lib/server/problems.ts';
import { contentTypeFor, isImageName } from '#lib/server/packages.ts';
import { listLanguages } from '#lib/server/languages.ts';
import { field } from '#lib/server/forms.ts';
import type { Actions, PageServerLoad, RequestEvent } from './$types';

const MAX_FILE_BYTES = 20_000_000;
const MAX_SOURCE_BYTES = 2_000_000;
const ROLES = ['checker', 'interactor', 'testbox'] as const;
type Role = (typeof ROLES)[number];

export const load: PageServerLoad = async (event) => {
	const db = event.locals.db;
	const { problem } = await loadProblem(db, event.locals.viewer, event.params.slug);
	const [v, files, langs] = await Promise.all([
		getVersion(db, problem.id, problem.currentVersion),
		getFiles(db, problem.id, problem.currentVersion),
		listLanguages(db)
	]);
	const programs = v!.programs;
	return {
		files: files.map((f) => ({ name: f.name, kind: f.kind, size: f.size })),
		programs: ROLES.map((role) => ({
			role,
			ref: programs[role]
				? {
						fileName: programs[role].fileName,
						languageId: programs[role].languageId,
						extra: (programs[role].extraFiles ?? []).map((x) => x.name)
					}
				: null
		})),
		languages: langs.map((l) => ({ id: l.id, name: l.name }))
	};
};

const cleanName = (n: string) =>
	n
		.split(/[\\/]/)
		.pop()!
		.replace(/[^\w.-]+/g, '-')
		.replace(/^\.+/, '')
		.slice(0, 100);

async function editVersion(event: RequestEvent) {
	const db = event.locals.db;
	const viewer = event.locals.viewer!;
	const { problem } = await loadProblem(db, viewer, event.params.slug);
	const w = await writableVersion(db, viewer, problem);
	return { db, problem, ...w, msg: w.created ? `Saved as version ${w.version}.` : 'Saved.' };
}

export const actions: Actions = {
	upload: async (event) => {
		const form = await event.request.formData();
		const kind: 'image' | 'attachment' =
			field(form, 'kind') === 'attachment' ? 'attachment' : 'image';
		const uploads = form.getAll('files').filter((f): f is File => f instanceof File && f.size > 0);
		if (!uploads.length) return fail(400, { fileError: 'Choose a file.' });
		if (uploads.some((f) => f.size > MAX_FILE_BYTES))
			return fail(400, { fileError: 'Each file can be up to 20 MB.' });
		if (kind === 'image' && uploads.some((f) => !isImageName(f.name) || f.name.endsWith('.svg')))
			return fail(400, { fileError: 'Images must be PNG, JPEG, GIF or WebP.' });
		const { db, problem, version, msg } = await editVersion(event);
		const rows = await Promise.all(
			uploads.map(async (f) => {
				const name = cleanName(f.name);
				const contentType = contentTypeFor(name);
				const b = await putBlob(new Uint8Array(await f.arrayBuffer()), contentType);
				return {
					problemId: problem.id,
					version,
					name,
					kind,
					hash: b.hash,
					size: b.size,
					contentType
				};
			})
		);
		await runBatch(db, [
			...rows.map((r) =>
				db
					.insert(problemFiles)
					.values(r)
					.onConflictDoUpdate({
						target: [problemFiles.problemId, problemFiles.version, problemFiles.name],
						set: { kind: r.kind, hash: r.hash, size: r.size, contentType: r.contentType }
					})
			),
			touchVersion(db, problem.id, version)
		]);
		return { saved: msg };
	},

	removeFile: async (event) => {
		const name = field(await event.request.formData(), 'name', 200);
		const { db, problem, version, msg } = await editVersion(event);
		await runBatch(db, [
			db
				.delete(problemFiles)
				.where(
					and(
						eq(problemFiles.problemId, problem.id),
						eq(problemFiles.version, version),
						eq(problemFiles.name, name)
					)
				),
			touchVersion(db, problem.id, version)
		]);
		return { saved: msg };
	},

	program: async (event) => {
		// Check who's asking before storing anything they upload.
		await loadProblem(event.locals.db, event.locals.viewer, event.params.slug);
		const form = await event.request.formData();
		const role = field(form, 'role') as Role;
		if (!ROLES.includes(role)) return fail(400, { programError: 'Pick what this program is.' });
		const languageId = field(form, 'languageId', 40);
		const db0 = event.locals.db;
		if (!(await listLanguages(db0)).some((l) => l.id === languageId))
			return fail(400, { programError: 'Pick a language.' });
		const main = form.get('source');
		if (!(main instanceof File) || !main.size)
			return fail(400, { programError: 'Choose the source file.' });
		const extras = form.getAll('extra').filter((f): f is File => f instanceof File && f.size > 0);
		if ([main, ...extras].some((f) => f.size > MAX_SOURCE_BYTES))
			return fail(400, { programError: 'Each source file can be up to 2 MB.' });
		const put = async (f: File) => ({
			name: cleanName(f.name),
			hash: (await putBlob(new Uint8Array(await f.arrayBuffer()), 'text/plain')).hash
		});
		const [m, ...x] = await Promise.all([put(main), ...extras.map(put)]);
		const { db, problem, version, msg } = await editVersion(event);
		const v = (await getVersion(db, problem.id, version))!;
		const programs: ProblemPrograms = {
			...v.programs,
			[role]: { hash: m.hash, languageId, fileName: m.name, ...(x.length ? { extraFiles: x } : {}) }
		};
		await db
			.update(problemVersions)
			.set({ programs, updatedAt: Date.now() })
			.where(and(eq(problemVersions.problemId, problem.id), eq(problemVersions.version, version)));
		return { saved: msg };
	},

	removeProgram: async (event) => {
		const role = field(await event.request.formData(), 'role') as Role;
		if (!ROLES.includes(role)) return fail(400, { programError: 'Pick what to remove.' });
		const { db, problem, version, msg } = await editVersion(event);
		const v = (await getVersion(db, problem.id, version))!;
		const programs = { ...v.programs };
		delete programs[role];
		await db
			.update(problemVersions)
			.set({ programs, updatedAt: Date.now() })
			.where(and(eq(problemVersions.problemId, problem.id), eq(problemVersions.version, version)));
		return { saved: msg };
	}
};
