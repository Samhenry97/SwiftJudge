import { fail } from '@sveltejs/kit';
import { and, desc, eq } from 'drizzle-orm';
import { contestProblems, problemVersions, problems } from '#lib/server/db/schema.ts';
import {
	editorContests,
	getVersion,
	isSiteAdmin,
	loadProblem,
	problemPins
} from '#lib/server/problems.ts';
import { importIntoProblem, storePackage } from '#lib/server/problems-import.ts';
import { MAX_PACKAGE_BYTES, parsePackage } from '#lib/server/packages.ts';
import { extensionMap, listLanguages } from '#lib/server/languages.ts';
import { activityRow } from '#lib/server/activity.ts';
import { field } from '#lib/server/forms.ts';
import { syncSearch } from '#lib/server/archive.ts';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async (event) => {
	const db = event.locals.db;
	const viewer = event.locals.viewer;
	const { problem } = await loadProblem(db, viewer, event.params.slug);
	const [versions, pins, roles] = await Promise.all([
		db
			.select({
				version: problemVersions.version,
				title: problemVersions.title,
				createdAt: problemVersions.createdAt,
				updatedAt: problemVersions.updatedAt,
				frozenAt: problemVersions.frozenAt
			})
			.from(problemVersions)
			.where(eq(problemVersions.problemId, problem.id))
			.orderBy(desc(problemVersions.version)),
		problemPins(db, problem.id),
		editorContests(db, viewer)
	]);
	const siteAdmin = isSiteAdmin(viewer);
	return {
		versions,
		pins: pins.map((p) => ({
			slug: p.slug,
			name: p.name,
			version: p.version,
			letter: p.letter,
			canMove: siteAdmin || roles.get(p.contestId) === 'contest_admin'
		}))
	};
};

export const actions: Actions = {
	visibility: async (event) => {
		const db = event.locals.db;
		const viewer = event.locals.viewer!;
		const { problem, access } = await loadProblem(db, viewer, event.params.slug);
		const to = field(await event.request.formData(), 'to');
		const from = problem.visibility;
		if (to === from) return {};
		// Contest admins can only open a problem up to shared. Everything else is site admins'.
		const allowed = access.canPublish || (from === 'contest' && to === 'shared' && access.canShare);
		if (!allowed || !['contest', 'shared', 'archive'].includes(to))
			return fail(403, { visibilityError: "You can't make that change." });
		const set: Partial<typeof problems.$inferInsert> = { visibility: to as 'contest' };
		if (to === 'archive') {
			set.archiveVersion = problem.currentVersion;
			set.archivedAt = Date.now();
		} else {
			set.archiveVersion = null;
			set.archivedAt = null;
		}
		await db.batch([
			db.update(problems).set(set).where(eq(problems.id, problem.id)),
			activityRow(db, viewer, {
				action: 'problem.visibility',
				target: problem.slug,
				details: { from, to }
			})
		]);
		await syncSearch(db, problem.id);
		return { saved: 'Saved.' };
	},

	archiveVersion: async (event) => {
		const db = event.locals.db;
		const viewer = event.locals.viewer!;
		const { problem, access } = await loadProblem(db, viewer, event.params.slug);
		if (!access.canPublish || problem.visibility !== 'archive')
			return fail(403, { visibilityError: "You can't change the archive's version." });
		await db
			.update(problems)
			.set({ archiveVersion: problem.currentVersion, archivedAt: Date.now() })
			.where(eq(problems.id, problem.id));
		await syncSearch(db, problem.id);
		return { saved: `The archive now shows version ${problem.currentVersion}.` };
	},

	move: async (event) => {
		const db = event.locals.db;
		const viewer = event.locals.viewer!;
		const { problem } = await loadProblem(db, viewer, event.params.slug);
		const form = await event.request.formData();
		const contestSlug = field(form, 'contest', 100);
		const version = Number(field(form, 'version', 10));
		const pin = (await problemPins(db, problem.id)).find((p) => p.slug === contestSlug);
		if (!pin) return fail(404, { moveError: "That contest doesn't use this problem." });
		const roles = await editorContests(db, viewer);
		if (!isSiteAdmin(viewer) && roles.get(pin.contestId) !== 'contest_admin')
			return fail(403, { moveError: 'Only admins of that contest can move it.' });
		if (!(await getVersion(db, problem.id, version)))
			return fail(400, { moveError: 'That version is gone.' });
		await db.batch([
			db
				.update(contestProblems)
				.set({ version })
				.where(
					and(
						eq(contestProblems.contestId, pin.contestId),
						eq(contestProblems.problemId, problem.id)
					)
				),
			activityRow(db, viewer, {
				contestId: pin.contestId,
				action: 'contest.problem_version',
				target: problem.slug,
				details: { from: pin.version, to: version }
			})
		]);
		return { saved: `${pin.name} now uses version ${version}.` };
	},

	import: async (event) => {
		const db = event.locals.db;
		const viewer = event.locals.viewer!;
		const { problem } = await loadProblem(db, viewer, event.params.slug);
		const file = (await event.request.formData()).get('package');
		if (!(file instanceof File) || !file.size)
			return fail(400, { importError: 'Choose a zip file.' });
		if (file.size > MAX_PACKAGE_BYTES)
			return fail(400, { importError: 'That package is over 40 MB.' });
		let parsed;
		try {
			parsed = parsePackage(
				new Uint8Array(await file.arrayBuffer()),
				extensionMap(await listLanguages(db))
			);
		} catch (e) {
			return fail(400, { importError: e instanceof Error ? e.message : 'That package is broken.' });
		}
		const { version } = await importIntoProblem(db, viewer, problem, await storePackage(parsed));
		await activityRow(db, viewer, {
			action: 'problem.imported',
			target: problem.slug,
			details: { version }
		});
		return { saved: `Imported into version ${version}.`, warnings: parsed.warnings };
	}
};
