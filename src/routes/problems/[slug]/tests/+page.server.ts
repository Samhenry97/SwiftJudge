import { fail } from '@sveltejs/kit';
import { unzipSync } from 'fflate';
import { getBlobText, putBlob } from '#lib/server/blobs.ts';
import {
	getTests,
	loadProblem,
	replaceTests,
	samplesFirst,
	testToNew,
	writableVersion,
	runBatch,
	type NewTest
} from '#lib/server/problems.ts';
import { naturalCompare } from '#lib/server/packages.ts';
import { field } from '#lib/server/forms.ts';
import type { Actions, PageServerLoad, RequestEvent } from './$types';

const MAX_TEST_BYTES = 32_000_000;
const MAX_ZIP_BYTES = 40_000_000;
const PREVIEW_BYTES = 2000;

export const load: PageServerLoad = async (event) => {
	const db = event.locals.db;
	const { problem } = await loadProblem(db, event.locals.viewer, event.params.slug);
	const tests = await getTests(db, problem.id, problem.currentVersion);
	// Show small samples inline, since teams will see them.
	const preview = async (hash: string, size: number) =>
		size <= PREVIEW_BYTES ? await getBlobText(hash) : null;
	const rows = await Promise.all(
		tests.map(async (t) => ({
			ord: t.ord,
			name: t.name,
			isSample: t.isSample,
			inputSize: t.inputSize,
			answerSize: t.answerSize,
			input: t.isSample ? await preview(t.inputHash, t.inputSize) : null,
			answer: t.isSample ? await preview(t.answerHash, t.answerSize) : null,
			hasInteraction: !!t.interactionHash
		}))
	);
	return { tests: rows };
};

/** Applies a change to the test list of the version being edited. */
async function change(event: RequestEvent, fn: (tests: NewTest[]) => NewTest[] | string) {
	const db = event.locals.db;
	const viewer = event.locals.viewer!;
	const { problem } = await loadProblem(db, viewer, event.params.slug);
	const { version, created } = await writableVersion(db, viewer, problem);
	const current = (await getTests(db, problem.id, version)).map(testToNew);
	const next = fn(current);
	if (typeof next === 'string') return fail(400, { testError: next });
	await runBatch(db, replaceTests(db, problem.id, version, next));
	return { saved: created ? `Saved as version ${version}.` : 'Saved.' };
}

/** Text from a textarea, or the bytes of an uploaded file if one was chosen. */
async function content(form: FormData, key: string): Promise<Uint8Array<ArrayBuffer> | null> {
	const file = form.get(`${key}File`);
	if (file instanceof File && file.size) {
		if (file.size > MAX_TEST_BYTES) return null;
		return new Uint8Array(await file.arrayBuffer());
	}
	const text = form.get(key);
	if (typeof text !== 'string') return new Uint8Array();
	return new TextEncoder().encode(text.replace(/\r\n/g, '\n'));
}

const ordOf = (form: FormData) => Number(field(form, 'ord', 10));

export const actions: Actions = {
	add: async (event) => {
		// Check who's asking before storing anything they upload.
		await loadProblem(event.locals.db, event.locals.viewer, event.params.slug);
		const form = await event.request.formData();
		const input = await content(form, 'input');
		const answer = await content(form, 'answer');
		if (!input || !answer) return fail(400, { testError: 'Each file can be up to 32 MB.' });
		if (!input.byteLength && !answer.byteLength)
			return fail(400, { testError: 'Enter an input or an answer.' });
		const isSample = form.get('isSample') === 'on';
		const [i, a] = await Promise.all([putBlob(input, 'text/plain'), putBlob(answer, 'text/plain')]);
		const name = field(form, 'name', 100)
			.trim()
			.replace(/[^\w./-]+/g, '-');
		return change(event, (tests) =>
			samplesFirst([
				...tests,
				{
					name: name || `${isSample ? 'sample' : 'secret'}/${tests.length + 1}`,
					isSample,
					inputHash: i.hash,
					answerHash: a.hash,
					inputSize: i.size,
					answerSize: a.size
				}
			])
		);
	},

	zip: async (event) => {
		// Check who's asking before storing anything they upload.
		await loadProblem(event.locals.db, event.locals.viewer, event.params.slug);
		const form = await event.request.formData();
		const file = form.get('zip');
		if (!(file instanceof File) || !file.size)
			return fail(400, { testError: 'Choose a zip file.' });
		if (file.size > MAX_ZIP_BYTES) return fail(400, { testError: 'That zip is over 40 MB.' });
		let files: Record<string, Uint8Array>;
		try {
			files = unzipSync(new Uint8Array(await file.arrayBuffer()), {
				filter: (f) => !f.name.endsWith('/') && !f.name.includes('__MACOSX')
			});
		} catch {
			return fail(400, { testError: "That file isn't a zip we can read." });
		}
		const replace = form.get('replace') === 'on';
		const inputs = Object.keys(files)
			.filter((n) => n.endsWith('.in'))
			.sort(naturalCompare);
		const added: NewTest[] = [];
		for (const n of inputs) {
			const ans = files[n.slice(0, -3) + '.ans'] ?? files[n.slice(0, -3) + '.out'];
			if (!ans) continue;
			const base = n.slice(0, -3).replace(/^data\//, '');
			const isSample = /(^|\/)sample/i.test(base);
			const interaction = files[n.slice(0, -3) + '.interaction'];
			const [i, a, x] = await Promise.all([
				putBlob(files[n] as Uint8Array<ArrayBuffer>, 'text/plain'),
				putBlob(ans as Uint8Array<ArrayBuffer>, 'text/plain'),
				interaction ? putBlob(interaction as Uint8Array<ArrayBuffer>, 'text/plain') : null
			]);
			added.push({
				name: base,
				isSample,
				inputHash: i.hash,
				answerHash: a.hash,
				inputSize: i.size,
				answerSize: a.size,
				interactionHash: x?.hash ?? null
			});
		}
		if (!added.length)
			return fail(400, { testError: 'No tests found. Name them like 1.in and 1.ans.' });
		return change(event, (tests) => samplesFirst([...(replace ? [] : tests), ...added]));
	},

	sample: async (event) => {
		const form = await event.request.formData();
		const ord = ordOf(form);
		const on = form.get('on') === 'yes';
		return change(event, (tests) =>
			tests[ord - 1]
				? samplesFirst(tests.map((t, i) => (i === ord - 1 ? { ...t, isSample: on } : t)))
				: 'That test is gone. Reload the page.'
		);
	},

	move: async (event) => {
		const form = await event.request.formData();
		const ord = ordOf(form);
		const dir = field(form, 'dir') === 'up' ? -1 : 1;
		return change(event, (tests) => {
			const i = ord - 1;
			const j = i + dir;
			if (!tests[i] || !tests[j]) return tests;
			if (tests[i].isSample !== tests[j].isSample) return 'Samples always come first.';
			const out = [...tests];
			[out[i], out[j]] = [out[j], out[i]];
			return out;
		});
	},

	remove: async (event) => {
		const ord = ordOf(await event.request.formData());
		return change(event, (tests) => tests.filter((_, i) => i !== ord - 1));
	}
};
