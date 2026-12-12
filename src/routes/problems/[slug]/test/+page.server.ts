import { fail, redirect } from '@sveltejs/kit';
import { env } from 'cloudflare:workers';
import { desc, eq } from 'drizzle-orm';
import { problemVersions } from '#lib/server/db/schema.ts';
import { getBlobPreview, putBlob } from '#lib/server/blobs.ts';
import { activityRow } from '#lib/server/activity.ts';
import { field, sourceField } from '#lib/server/forms.ts';
import { listLanguages } from '#lib/server/languages.ts';
import { actorId, getTests, getVersion, loadProblem, runBatch } from '#lib/server/problems.ts';
import { checkSource, languageAvailable } from '#lib/server/judging/submit.ts';
import { PRACTICE_ROOM } from '#lib/server/judging/rules.ts';
import { roomStub } from '#lib/server/judging/stubs.ts';
import { slowestTest, suggestedLimitMs, type TestRunSpec } from '#lib/server/judging/testruns.ts';
import {
	deleteSolution,
	getSolutions,
	listSolutions,
	solutionNameError,
	solutionWrites
} from '#lib/server/solutions.ts';
import { isExpectedVerdict, MAX_SOLUTION_BYTES } from '#lib/solutions.ts';
import { formatSize } from '#lib/format.ts';
import { effectiveLimits, resolveSettings, SYSTEM_DEFAULTS } from '#lib/settings.ts';
import type { Actions, PageServerLoad, RequestEvent } from './$types';

const room = () => roomStub(env, PRACTICE_ROOM);

export const load: PageServerLoad = async (event) => {
	event.depends('app:testruns');
	const db = event.locals.db;
	const { problem } = await loadProblem(db, event.locals.viewer, event.params.slug);
	const [versions, langs, solutions, runs] = await Promise.all([
		db
			.select({ version: problemVersions.version, frozenAt: problemVersions.frozenAt })
			.from(problemVersions)
			.where(eq(problemVersions.problemId, problem.id))
			.orderBy(desc(problemVersions.version)),
		listLanguages(db),
		listSolutions(db, problem.id),
		// Null when the room can't be reached, for example `vite dev` run without `pnpm dev`.
		room()
			.listTestRuns(PRACTICE_ROOM, problem.id)
			.catch(() => null)
	]);
	const current = (await getVersion(db, problem.id, problem.currentVersion))!;
	const settings = resolveSettings(SYSTEM_DEFAULTS, null, current.settings);
	const languages = langs
		.filter((l) => languageAvailable(l, settings))
		.map((l) => ({
			id: l.id,
			name: l.name,
			extensions: l.extensions,
			editorMode: l.editorMode,
			version: l.version,
			notes: l.notes
		}));

	// A kept solution opened in the code box. Too big a file only gets its name and size.
	const openId = event.url.searchParams.get('solution');
	const sol = openId ? solutions.find((s) => s.id === openId) : undefined;
	const text = sol ? await getBlobPreview(sol.sourceHash) : null;
	const opened = sol
		? {
				id: sol.id,
				name: sol.name,
				languageId: sol.languageId,
				sourceSize: sol.sourceSize,
				source: text && !text.cut ? text.text : null
			}
		: null;

	const runId = event.url.searchParams.get('run');
	const run = runId && runs ? await room().testRun(PRACTICE_ROOM, problem.id, runId) : null;
	let detail = null;
	if (run) {
		const [tests, version, source] = await Promise.all([
			getTests(db, problem.id, run.version),
			getVersion(db, problem.id, run.version),
			getBlobPreview(run.sourceHash)
		]);
		const names = new Map(tests.map((t) => [t.ord, t]));
		const lang = langs.find((l) => l.id === run.languageId);
		const limitMs =
			version && lang
				? effectiveLimits(resolveSettings(SYSTEM_DEFAULTS, null, version.settings), lang)
						.timeLimitMs
				: null;
		const slowest = run.result ? slowestTest(run.result) : null;
		detail = {
			id: run.id,
			label: run.label,
			version: run.version,
			interactive: version?.kind === 'interactive',
			language: lang?.name ?? run.languageId,
			source: source?.text ?? '',
			sourceSize: run.sourceSize,
			sourceCut: !!source?.cut,
			state: run.state,
			expected: run.expected,
			createdAt: run.createdAt,
			verdict: run.result?.verdict ?? null,
			compileOutput: run.result?.compileOutput ?? null,
			judgeMessage: run.result?.judgeMessage ?? null,
			limitMs,
			slowestMs: slowest,
			suggestMs:
				run.result?.verdict === 'AC' && slowest !== null && limitMs !== null
					? suggestedLimitMs(slowest, limitMs)
					: null,
			tests: (run.result?.tests ?? []).map((t) => ({
				ord: t.ord,
				name: names.get(t.ord)?.name ?? null,
				isSample: names.get(t.ord)?.isSample ?? null,
				verdict: t.verdict,
				timeMs: t.timeMs ?? null,
				wallMs: t.wallMs ?? null,
				memoryKb: t.memoryKb ?? null,
				exitCode: t.exitCode ?? null,
				signal: t.signal ?? null,
				slowerTimeMs: t.slowerTimeMs ?? null,
				skipped: t.skipped ?? null,
				message: t.message ?? null,
				stderr: t.stderr ?? null,
				hasOutput: !!t.outputKey,
				outputTruncated: t.outputTruncated ?? null,
				outputBytes: t.outputBytes ?? null
			}))
		};
	}

	return {
		versions,
		languages,
		maxKb: settings.rateLimits.sourceKb,
		solutions: solutions.map((s) => ({
			id: s.id,
			name: s.name,
			languageId: s.languageId,
			language: langs.find((l) => l.id === s.languageId)?.name ?? s.languageId,
			expected: s.expected,
			sourceSize: s.sourceSize
		})),
		runs,
		detail,
		opened
	};
};

async function setup(event: RequestEvent) {
	const db = event.locals.db;
	const viewer = event.locals.viewer!;
	const { problem } = await loadProblem(db, viewer, event.params.slug);
	const form = await event.request.formData();
	const version = Number(field(form, 'version', 10)) || problem.currentVersion;
	const versionRow = await getVersion(db, problem.id, version);
	return { db, viewer, problem, form, version, versionRow };
}

/** Queues test runs and returns their ids, or a message to show. */
async function start(specs: TestRunSpec[], by: string) {
	try {
		return await room().startTestRuns(PRACTICE_ROOM, specs, by);
	} catch {
		return { error: 'Test runs only work in a deployed build, not in `vite dev`.' };
	}
}

export const actions: Actions = {
	run: async (event) => {
		const { db, viewer, problem, form, version, versionRow } = await setup(event);
		const languageId = field(form, 'language', 40);
		const source = sourceField(form);
		const keep = { languageId, source };
		if (!versionRow) return fail(400, { ...keep, runError: 'That version is missing.' });
		const settings = resolveSettings(SYSTEM_DEFAULTS, null, versionRow.settings);
		const lang = (await listLanguages(db)).find((l) => l.id === languageId);
		if (!languageAvailable(lang, settings))
			return fail(400, { ...keep, runError: 'Choose a language this problem allows.' });
		const bad = checkSource(source, settings);
		if (bad) return fail(400, { ...keep, runError: bad });
		const blob = await putBlob(source, 'text/plain');
		const r = await start(
			[
				{
					problemId: problem.id,
					version,
					languageId,
					sourceHash: blob.hash,
					sourceSize: blob.size,
					label: field(form, 'label', 100).trim() || 'Pasted code',
					solutionId: null,
					expected: null
				}
			],
			actorId(viewer)
		);
		if ('error' in r) return fail(400, { ...keep, runError: r.error });
		redirect(303, `?run=${r.ids[0]}`);
	},

	runSolutions: async (event) => {
		const { db, viewer, problem, form, version, versionRow } = await setup(event);
		if (!versionRow) return fail(400, { solutionError: 'That version is missing.' });
		const ids = form.getAll('solution').map(String);
		const sols = ids.length
			? await getSolutions(db, problem.id, ids)
			: await listSolutions(db, problem.id);
		if (!sols.length) return fail(400, { solutionError: 'There are no solutions to run.' });
		const specs: TestRunSpec[] = sols.map((s) => ({
			problemId: problem.id,
			version,
			languageId: s.languageId,
			sourceHash: s.sourceHash,
			sourceSize: s.sourceSize,
			label: s.name,
			solutionId: s.id,
			expected: s.expected
		}));
		const r = await start(specs, actorId(viewer));
		if ('error' in r) return fail(400, { solutionError: r.error });
		redirect(303, r.ids.length === 1 ? `?run=${r.ids[0]}` : '?');
	},

	saveSolution: async (event) => {
		const { db, viewer, problem, form } = await setup(event);
		const name = field(form, 'name', 200).trim();
		const expected = field(form, 'expected', 10);
		const languageId = field(form, 'language', 40);
		const source = sourceField(form);
		const keep = { languageId, source, name, expected };
		const bad = solutionNameError(name);
		if (bad) return fail(400, { ...keep, saveError: bad });
		if (!isExpectedVerdict(expected))
			return fail(400, { ...keep, saveError: 'Choose the verdict it should get.' });
		if (!(await listLanguages(db)).some((l) => l.id === languageId))
			return fail(400, { ...keep, saveError: 'Choose a language.' });
		if (!source.trim()) return fail(400, { ...keep, saveError: 'The code box is empty.' });
		const blob = await putBlob(source, 'text/plain');
		if (blob.size > MAX_SOLUTION_BYTES)
			return fail(400, {
				...keep,
				saveError: `Solutions can be at most ${formatSize(MAX_SOLUTION_BYTES)}.`
			});
		const existing = await listSolutions(db, problem.id);
		if (existing.some((s) => s.name === name))
			return fail(400, {
				...keep,
				saveError: 'A solution with that name already exists. Delete it first or pick another name.'
			});
		await runBatch(db, [
			...solutionWrites(db, problem.id, actorId(viewer), [
				{ name, languageId, expected, sourceHash: blob.hash, sourceSize: blob.size }
			]),
			activityRow(db, viewer, {
				action: 'problem.solution_added',
				target: problem.slug,
				details: { name, expected }
			})
		]);
		return { saved: `Saved ${name}.` };
	},

	deleteSolution: async (event) => {
		const { db, viewer, problem, form } = await setup(event);
		const id = field(form, 'id', 40);
		const [sol] = await getSolutions(db, problem.id, [id]);
		if (!sol) return fail(404, { solutionError: 'That solution is gone already.' });
		await runBatch(db, [
			deleteSolution(db, problem.id, id),
			activityRow(db, viewer, {
				action: 'problem.solution_removed',
				target: problem.slug,
				details: { name: sol.name }
			})
		]);
		return { saved: `Deleted ${sol.name}.` };
	}
};
