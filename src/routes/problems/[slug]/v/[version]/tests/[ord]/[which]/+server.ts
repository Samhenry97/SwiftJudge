import { error } from '@sveltejs/kit';
import { and, eq } from 'drizzle-orm';
import { problemTests } from '#lib/server/db/schema.ts';
import { getBlob } from '#lib/server/blobs.ts';
import { loadProblem } from '#lib/server/problems.ts';
import type { RequestHandler } from './$types';

/** A test's input or answer, for editors only. */
export const GET: RequestHandler = async (event) => {
	const db = event.locals.db;
	const { problem } = await loadProblem(db, event.locals.viewer, event.params.slug);
	const version = Number(event.params.version);
	const ord = Number(event.params.ord);
	const which = event.params.which;
	if (which !== 'in' && which !== 'ans') error(404, 'No test here.');
	const [test] = await db
		.select()
		.from(problemTests)
		.where(
			and(
				eq(problemTests.problemId, problem.id),
				eq(problemTests.version, version),
				eq(problemTests.ord, ord)
			)
		)
		.limit(1);
	const object = test ? await getBlob(which === 'in' ? test.inputHash : test.answerHash) : null;
	if (!test || !object) error(404, 'No test here.');
	const name = `${test.name.replace(/[^\w.-]+/g, '-')}.${which}`;
	return new Response(object.body, {
		headers: {
			'content-type': 'text/plain; charset=utf-8',
			'content-disposition': `inline; filename="${name}"`,
			'cache-control': 'private, no-store',
			'x-content-type-options': 'nosniff'
		}
	});
};
