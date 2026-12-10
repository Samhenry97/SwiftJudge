import { error } from '@sveltejs/kit';
import { getVersion, loadProblem } from '#lib/server/problems.ts';
import { exportVersion } from '#lib/server/problems-import.ts';
import type { RequestHandler } from './$types';

/** A Kattis package zip of one version, for editors. */
export const GET: RequestHandler = async (event) => {
	const db = event.locals.db;
	const { problem } = await loadProblem(db, event.locals.viewer, event.params.slug);
	const v = await getVersion(db, problem.id, Number(event.params.version));
	if (!v) error(404, 'No version here.');
	const zip = await exportVersion(db, problem, v);
	return new Response(zip as Uint8Array<ArrayBuffer>, {
		headers: {
			'content-type': 'application/zip',
			'content-disposition': `attachment; filename="${problem.slug}-v${v.version}.zip"`,
			'cache-control': 'private, no-store'
		}
	});
};
