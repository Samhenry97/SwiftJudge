import { error, json } from '@sveltejs/kit';
import { getFiles, loadProblem } from '#lib/server/problems.ts';
import { renderVersion } from '#lib/server/statement.ts';
import type { RequestHandler } from './$types';

/** Renders the statement editor's text for the preview. */
export const POST: RequestHandler = async (event) => {
	const db = event.locals.db;
	const { problem } = await loadProblem(db, event.locals.viewer, event.params.slug);
	const body = (await event.request.json().catch(() => null)) as { md?: unknown } | null;
	if (typeof body?.md !== 'string') error(400, 'Send the statement as text.');
	if (body.md.length > 200_000) error(413, 'That statement is too long.');
	const files = await getFiles(db, problem.id, problem.currentVersion);
	return json({ html: renderVersion(problem.slug, problem.currentVersion, body.md, files) });
};
