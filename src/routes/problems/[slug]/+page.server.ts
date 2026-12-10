import { fail } from '@sveltejs/kit';
import { and, asc, eq } from 'drizzle-orm';
import {
	problemTags,
	problemVersions,
	problems,
	tags,
	PROBLEM_KINDS,
	type ProblemKind
} from '#lib/server/db/schema.ts';
import {
	getFiles,
	getProblemTags,
	getVersion,
	loadProblem,
	writableVersion,
	runBatch
} from '#lib/server/problems.ts';
import { renderVersion } from '#lib/server/statement.ts';
import { activityRow } from '#lib/server/activity.ts';
import { field } from '#lib/server/forms.ts';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async (event) => {
	const db = event.locals.db;
	const { problem } = await loadProblem(db, event.locals.viewer, event.params.slug);
	const v = (await getVersion(db, problem.id, problem.currentVersion))!;
	const [files, mine, allTags] = await Promise.all([
		getFiles(db, problem.id, v.version),
		getProblemTags(db, problem.id),
		db.select().from(tags).orderBy(asc(tags.name))
	]);
	return {
		statementMd: v.statementMd,
		html: renderVersion(problem.slug, v.version, v.statementMd, files),
		images: files.filter((f) => f.kind === 'image').map((f) => f.name),
		tags: allTags,
		myTags: mine.map((t) => t.id),
		warnings: event.url.searchParams.get('imported')?.split('\n').slice(0, 30) ?? []
	};
};

export const actions: Actions = {
	statement: async (event) => {
		const db = event.locals.db;
		const viewer = event.locals.viewer!;
		const { problem } = await loadProblem(db, viewer, event.params.slug);
		const form = await event.request.formData();
		const title = field(form, 'title', 300).trim();
		const kind = field(form, 'kind') as ProblemKind;
		const statementMd = field(form, 'statementMd', 200_000).replace(/\r\n/g, '\n');
		if (!title || title.length > 200)
			return fail(400, { statementError: 'Give the problem a title of up to 200 characters.' });
		if (!PROBLEM_KINDS.includes(kind)) return fail(400, { statementError: 'Pick a kind.' });
		const { version, created } = await writableVersion(db, viewer, problem);
		await runBatch(db, [
			db
				.update(problemVersions)
				.set({ title, kind, statementMd, updatedAt: Date.now() })
				.where(
					and(eq(problemVersions.problemId, problem.id), eq(problemVersions.version, version))
				),
			...(created
				? [
						activityRow(db, viewer, {
							action: 'problem.version_created',
							target: problem.slug,
							details: { version }
						})
					]
				: [])
		]);
		return { saved: created ? `Saved as version ${version}.` : 'Saved.' };
	},

	details: async (event) => {
		const db = event.locals.db;
		const viewer = event.locals.viewer!;
		const { problem } = await loadProblem(db, viewer, event.params.slug);
		const form = await event.request.formData();
		const d = field(form, 'difficulty');
		const difficulty = d ? Number(d) : null;
		if (
			difficulty !== null &&
			!(Number.isInteger(difficulty) && difficulty >= 1 && difficulty <= 5)
		)
			return fail(400, { detailsError: 'Pick a difficulty from 1 to 5.' });
		const wanted = new Set(form.getAll('tag').filter((t): t is string => typeof t === 'string'));
		const valid = (await db.select({ id: tags.id }).from(tags))
			.map((t) => t.id)
			.filter((id) => wanted.has(id));
		const before = (await getProblemTags(db, problem.id))
			.map((t) => t.id)
			.sort()
			.join();
		await runBatch(db, [
			db.update(problems).set({ difficulty }).where(eq(problems.id, problem.id)),
			db.delete(problemTags).where(eq(problemTags.problemId, problem.id)),
			...(valid.length
				? [db.insert(problemTags).values(valid.map((tagId) => ({ problemId: problem.id, tagId })))]
				: []),
			...(before !== [...valid].sort().join()
				? [activityRow(db, viewer, { action: 'problem.tags', target: problem.slug })]
				: [])
		]);
		return { detailsSaved: true };
	}
};
