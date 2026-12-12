import { getVersion, loadProblem, lockReason } from '#lib/server/problems.ts';
import { printedIn } from '#lib/server/problemset.ts';
import type { LayoutServerLoad } from './$types';

export const load: LayoutServerLoad = async (event) => {
	const db = event.locals.db;
	const { problem, access } = await loadProblem(db, event.locals.viewer, event.params.slug);
	const version = (await getVersion(db, problem.id, problem.currentVersion))!;
	const locked = await lockReason(db, problem, version);
	return {
		problem: {
			id: problem.id,
			slug: problem.slug,
			visibility: problem.visibility,
			difficulty: problem.difficulty,
			currentVersion: problem.currentVersion,
			archiveVersion: problem.archiveVersion
		},
		title: version.title,
		kind: version.kind,
		/** Why the next edit starts a new version, or null if edits change this one. */
		locked,
		/**
		 * Whether a contest printed this version, so edits in place put its PDF out of date. Not
		 * which contest: editors from other contests mustn't learn a private contest's name.
		 */
		printed: !locked && (await printedIn(db, problem.id, problem.currentVersion)),
		access
	};
};
