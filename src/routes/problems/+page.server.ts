import { error, fail, redirect } from '@sveltejs/kit';
import { editorContests, isSiteAdmin, listLibrary, slugError } from '#lib/server/problems.ts';
import { createProblem, emptyProblem, storePackage } from '#lib/server/problems-import.ts';
import { MAX_PACKAGE_BYTES, parsePackage } from '#lib/server/packages.ts';
import { extensionMap, listLanguages } from '#lib/server/languages.ts';
import { field } from '#lib/server/forms.ts';
import { pageFrom, pager } from '#lib/server/paging.ts';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async (event) => {
	const viewer = event.locals.viewer;
	if (!viewer) redirect(303, `/signin?next=${encodeURIComponent('/problems')}`);
	const db = event.locals.db;
	const siteAdmin = isSiteAdmin(viewer);
	if (!siteAdmin && !(await editorContests(db, viewer)).size) {
		error(403, 'The problem library is for contest staff.');
	}
	const q = event.url.searchParams.get('q')?.slice(0, 100) ?? '';
	const paging = pageFrom(event.url);
	const { rows, total } = await listLibrary(db, viewer, { q, paging });
	return { problems: rows, pager: pager(event.url, paging, total), q, canCreate: siteAdmin };
};

export const actions: Actions = {
	create: async (event) => {
		const viewer = event.locals.viewer;
		if (!isSiteAdmin(viewer)) error(403, 'Only site admins can create problems here.');
		const form = await event.request.formData();
		const title = field(form, 'title', 300).trim();
		const slug = field(form, 'slug', 100).trim().toLowerCase();
		if (!title) return fail(400, { title, slug, createError: 'Give the problem a title.' });
		if (title.length > 200)
			return fail(400, { title, slug, createError: 'Use at most 200 characters.' });
		if (slug) {
			const e = slugError(slug);
			if (e) return fail(400, { title, slug, createError: e });
		}
		const p = await createProblem(event.locals.db, viewer!, emptyProblem(title), {
			slug: slug || undefined,
			imported: false
		});
		redirect(303, `/problems/${p.slug}`);
	},

	import: async (event) => {
		const viewer = event.locals.viewer;
		if (!isSiteAdmin(viewer)) error(403, 'Only site admins can import problems here.');
		const file = (await event.request.formData()).get('package');
		if (!(file instanceof File) || !file.size)
			return fail(400, { importError: 'Choose a zip file.' });
		if (file.size > MAX_PACKAGE_BYTES)
			return fail(400, { importError: 'That package is over 40 MB.' });
		const db = event.locals.db;
		let parsed;
		try {
			parsed = parsePackage(
				new Uint8Array(await file.arrayBuffer()),
				extensionMap(await listLanguages(db))
			);
		} catch (e) {
			return fail(400, { importError: e instanceof Error ? e.message : 'That package is broken.' });
		}
		const p = await createProblem(db, viewer!, await storePackage(parsed), {
			slug: file.name
				.replace(/\.zip$/i, '')
				.toLowerCase()
				.replace(/[^a-z0-9-]+/g, '-')
				.replace(/^-+|-+$/g, ''),
			imported: true
		});
		const warn = parsed.warnings.length
			? `?imported=${encodeURIComponent(parsed.warnings.join('\n'))}`
			: '';
		redirect(303, `/problems/${p.slug}${warn}`);
	}
};
