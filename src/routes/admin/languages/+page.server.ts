import { fail } from '@sveltejs/kit';
import { eq } from 'drizzle-orm';
import { languages } from '#lib/server/db/schema.ts';
import { requireSiteAdmin } from '#lib/server/auth.ts';
import { checkLanguage, joinCommand, listLanguages } from '#lib/server/languages.ts';
import { activityRow } from '#lib/server/activity.ts';
import { field } from '#lib/server/forms.ts';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async (event) => {
	requireSiteAdmin(event);
	const all = await listLanguages(event.locals.db);
	return {
		languages: all.map((l) => ({
			...l,
			extensions: l.extensions.join(' '),
			compileCmd: joinCommand(l.compileCmd),
			runCmd: joinCommand(l.runCmd)
		}))
	};
};

function read(form: FormData) {
	return checkLanguage({
		id: field(form, 'id', 40),
		name: field(form, 'name', 100),
		version: field(form, 'version', 300),
		sourceName: field(form, 'sourceName', 100),
		extensions: field(form, 'extensions', 200),
		compileCmd: field(form, 'compileCmd', 1000),
		runCmd: field(form, 'runCmd', 1000),
		timeFactor: field(form, 'timeFactor', 20),
		memoryFactor: field(form, 'memoryFactor', 20),
		maxProcesses: field(form, 'maxProcesses', 10),
		editorMode: field(form, 'editorMode', 40),
		notes: field(form, 'notes', 600),
		enabled: form.get('enabled') === 'on',
		ord: field(form, 'ord', 10)
	});
}

export const actions: Actions = {
	save: async (event) => {
		requireSiteAdmin(event);
		const db = event.locals.db;
		const form = await event.request.formData();
		const isNew = form.get('new') === 'yes';
		const row = read(form);
		if (typeof row === 'string') return fail(400, { id: field(form, 'id', 40), error: row });
		const [existing] = await db.select().from(languages).where(eq(languages.id, row.id)).limit(1);
		if (isNew && existing)
			return fail(400, { id: row.id, error: 'A language already has that ID.' });
		if (!isNew && !existing) return fail(404, { id: row.id, error: 'That language is gone.' });
		await db.batch([
			isNew
				? db.insert(languages).values(row)
				: db.update(languages).set(row).where(eq(languages.id, row.id)),
			activityRow(db, event.locals.viewer, {
				action: isNew ? 'language.created' : 'language.changed',
				target: row.id
			})
		]);
		return { id: row.id, saved: true };
	}
};
