import { error } from '@sveltejs/kit';
import { env } from 'cloudflare:workers';
import { blobKey } from '#lib/server/blobs.ts';
import { getTests, loadProblem } from '#lib/server/problems.ts';
import { PRACTICE_ROOM } from '#lib/server/judging/rules.ts';
import { roomStub } from '#lib/server/judging/stubs.ts';
import { textFileResponse } from '#lib/server/text-file.ts';
import type { RequestHandler } from './$types';

/** A test run's files for the diff view: a test's input, expected answer or the run's output. */
export const GET: RequestHandler = async (event) => {
	const db = event.locals.db;
	const { problem } = await loadProblem(db, event.locals.viewer, event.params.slug);
	const run = await roomStub(env, PRACTICE_ROOM)
		.testRun(PRACTICE_ROOM, problem.id, event.params.run)
		.catch(() => null);
	if (!run) error(404, 'That test run has expired.');
	const ord = Number(event.params.ord);
	const which = event.params.which;
	let key: string | null = null;
	if (which === 'output') {
		key = run.result?.tests.find((t) => t.ord === ord)?.outputKey ?? null;
	} else if (which === 'input' || which === 'answer') {
		const t = (await getTests(db, problem.id, run.version)).find((t) => t.ord === ord);
		if (t) key = blobKey(which === 'input' ? t.inputHash : t.answerHash);
	}
	return textFileResponse(key, event.url, `${problem.slug}-${ord}.${which}`);
};
