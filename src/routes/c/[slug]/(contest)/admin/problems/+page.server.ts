import { fail, redirect } from '@sveltejs/kit';
import { and, asc, eq } from 'drizzle-orm';
import { contestProblems, divisions, problems } from '#lib/server/db/schema.ts';
import { loadContest } from '#lib/server/auth.ts';
import {
	addToContestRow,
	contestProblemList,
	isLetter,
	listLibrary,
	nextSlot,
	problemAccess
} from '#lib/server/problems.ts';
import { createProblem, emptyProblem, storePackage } from '#lib/server/problems-import.ts';
import { MAX_PACKAGE_BYTES, parsePackage } from '#lib/server/packages.ts';
import { extensionMap, listLanguages } from '#lib/server/languages.ts';
import { activityRow } from '#lib/server/activity.ts';
import { field } from '#lib/server/forms.ts';
import { pageFrom, pager } from '#lib/server/paging.ts';
import { env } from 'cloudflare:workers';
import { boardChanged } from '#lib/server/live-views.ts';
import { latestLocks, problemsetParts, staleness } from '#lib/server/problemset.ts';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async (event) => {
	const { contest } = await loadContest(event, event.params.slug, 'manage');
	const db = event.locals.db;
	const q = event.url.searchParams.get('q')?.slice(0, 100) ?? '';
	const paging = pageFrom(event.url, 'page', 20);
	const [list, library, divs, parts, locks] = await Promise.all([
		contestProblemList(db, contest.id),
		listLibrary(db, event.locals.viewer, { q, paging, addingTo: contest.id }),
		db
			.select({ id: divisions.id, name: divisions.name })
			.from(divisions)
			.where(eq(divisions.contestId, contest.id))
			.orderBy(asc(divisions.name)),
		problemsetParts(db, contest.id),
		latestLocks(db, contest.id)
	]);
	// A printed problemset that no longer matches the problems (PLAN.md section 12).
	const stalePdf = parts.some((p) => {
		const lock = locks.get(p.divisionId);
		return lock && staleness(lock.versions, p.problems).length > 0;
	});
	return {
		stalePdf,
		problems: list.map((p) => ({
			problemId: p.problemId,
			slug: p.slug,
			title: p.title,
			letter: p.letter,
			version: p.version,
			currentVersion: p.currentVersion,
			divisions: p.divisions
		})),
		library: library.rows,
		libraryPager: pager(event.url, paging, library.total),
		q,
		divisions: divs
	};
};

export const actions: Actions = {
	create: async (event) => {
		const { contest } = await loadContest(event, event.params.slug, 'manage');
		const title = field(await event.request.formData(), 'title', 300).trim();
		if (!title || title.length > 200)
			return fail(400, { error: 'Give the problem a title of up to 200 characters.' });
		const p = await createProblem(event.locals.db, event.locals.viewer!, emptyProblem(title), {
			contestId: contest.id,
			imported: false
		});
		redirect(303, `/problems/${p.slug}`);
	},

	import: async (event) => {
		const { contest } = await loadContest(event, event.params.slug, 'manage');
		const db = event.locals.db;
		const file = (await event.request.formData()).get('package');
		if (!(file instanceof File) || !file.size) return fail(400, { error: 'Choose a zip file.' });
		if (file.size > MAX_PACKAGE_BYTES) return fail(400, { error: 'That package is over 40 MB.' });
		let parsed;
		try {
			parsed = parsePackage(
				new Uint8Array(await file.arrayBuffer()),
				extensionMap(await listLanguages(db))
			);
		} catch (e) {
			return fail(400, { error: e instanceof Error ? e.message : 'That package is broken.' });
		}
		const slug = file.name
			.replace(/\.zip$/i, '')
			.toLowerCase()
			.replace(/[^a-z0-9-]+/g, '-')
			.replace(/^-+|-+$/g, '');
		const p = await createProblem(db, event.locals.viewer!, await storePackage(parsed), {
			slug,
			contestId: contest.id,
			imported: true
		});
		const warn = parsed.warnings.length
			? `?imported=${encodeURIComponent(parsed.warnings.join('\n'))}`
			: '';
		redirect(303, `/problems/${p.slug}${warn}`);
	},

	add: async (event) => {
		const { contest } = await loadContest(event, event.params.slug, 'manage');
		const db = event.locals.db;
		const id = field(await event.request.formData(), 'problemId', 40);
		const [problem] = await db.select().from(problems).where(eq(problems.id, id)).limit(1);
		if (!problem || !(await problemAccess(db, event.locals.viewer, problem)).canAdd)
			return fail(404, { error: "That problem isn't in your library." });
		const list = await contestProblemList(db, contest.id);
		if (list.some((p) => p.problemId === id))
			return fail(400, { error: 'This contest already has that problem.' });
		await db.batch([
			addToContestRow(db, contest.id, id, problem.currentVersion, nextSlot(list)),
			activityRow(db, event.locals.viewer, {
				contestId: contest.id,
				action: 'contest.problem_added',
				target: problem.slug,
				details: { version: problem.currentVersion }
			})
		]);
		await boardChanged(env, contest.id);
		return { saved: 'Added.' };
	},

	update: async (event) => {
		const { contest } = await loadContest(event, event.params.slug, 'manage');
		const db = event.locals.db;
		const form = await event.request.formData();
		const id = field(form, 'problemId', 40);
		const letter = field(form, 'letter', 10).trim().toUpperCase();
		if (!isLetter(letter))
			return fail(400, {
				error: 'Use a letter, optionally followed by up to two letters or digits.'
			});
		const list = await contestProblemList(db, contest.id);
		const row = list.find((p) => p.problemId === id);
		if (!row) return fail(404, { error: "This contest doesn't have that problem." });
		if (list.some((p) => p.letter === letter && p.problemId !== id))
			return fail(400, { error: `Another problem already uses ${letter}.` });
		const divs = await db
			.select({ id: divisions.id })
			.from(divisions)
			.where(eq(divisions.contestId, contest.id));
		let chosen: string[] | null = null;
		if (divs.length) {
			chosen = divs.map((d) => d.id).filter((d) => form.get(`div.${d}`) === 'on');
			if (chosen.length === divs.length) chosen = null;
		}
		await db.batch([
			db
				.update(contestProblems)
				.set({ letter, divisions: chosen })
				.where(and(eq(contestProblems.contestId, contest.id), eq(contestProblems.problemId, id))),
			activityRow(db, event.locals.viewer, {
				contestId: contest.id,
				action: 'contest.problem_changed',
				target: row.slug,
				details: { letter }
			})
		]);
		await boardChanged(env, contest.id);
		return { saved: 'Saved.' };
	},

	move: async (event) => {
		const { contest } = await loadContest(event, event.params.slug, 'manage');
		const db = event.locals.db;
		const id = field(await event.request.formData(), 'problemId', 40);
		const row = (await contestProblemList(db, contest.id)).find((p) => p.problemId === id);
		if (!row) return fail(404, { error: "This contest doesn't have that problem." });
		await db.batch([
			db
				.update(contestProblems)
				.set({ version: row.currentVersion })
				.where(and(eq(contestProblems.contestId, contest.id), eq(contestProblems.problemId, id))),
			activityRow(db, event.locals.viewer, {
				contestId: contest.id,
				action: 'contest.problem_version',
				target: row.slug,
				details: { from: row.version, to: row.currentVersion }
			})
		]);
		await boardChanged(env, contest.id);
		return { saved: `${row.letter} now uses version ${row.currentVersion}.` };
	},

	remove: async (event) => {
		const { contest } = await loadContest(event, event.params.slug, 'manage');
		const db = event.locals.db;
		const id = field(await event.request.formData(), 'problemId', 40);
		const row = (await contestProblemList(db, contest.id)).find((p) => p.problemId === id);
		if (!row) return fail(404, { error: "This contest doesn't have that problem." });
		await db.batch([
			db
				.delete(contestProblems)
				.where(and(eq(contestProblems.contestId, contest.id), eq(contestProblems.problemId, id))),
			activityRow(db, event.locals.viewer, {
				contestId: contest.id,
				action: 'contest.problem_removed',
				target: row.slug,
				details: { letter: row.letter }
			})
		]);
		await boardChanged(env, contest.id);
		return { saved: 'Removed.' };
	}
};
