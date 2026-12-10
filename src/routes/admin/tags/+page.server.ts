import { fail } from '@sveltejs/kit';
import { asc, eq, sql } from 'drizzle-orm';
import { problemTags, tags } from '#lib/server/db/schema.ts';
import { requireSiteAdmin } from '#lib/server/auth.ts';
import { activityRow } from '#lib/server/activity.ts';
import { field } from '#lib/server/forms.ts';
import { ulid } from '#lib/server/ids.ts';
import { slugify } from '#lib/usernames.ts';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async (event) => {
	requireSiteAdmin(event);
	const rows = await event.locals.db
		.select({
			id: tags.id,
			name: tags.name,
			slug: tags.slug,
			problems: sql<number>`(select count(*) from ${problemTags} where ${problemTags.tagId} = ${tags.id})`
		})
		.from(tags)
		.orderBy(asc(tags.name));
	return { tags: rows };
};

const tagSlug = (name: string) => slugify(name).replace(/\./g, '-').slice(0, 48);

export const actions: Actions = {
	add: async (event) => {
		requireSiteAdmin(event);
		const db = event.locals.db;
		const name = field(await event.request.formData(), 'name', 100).trim();
		if (!name || name.length > 40) return fail(400, { name, error: 'Use 1 to 40 characters.' });
		const slug = tagSlug(name);
		if (!slug) return fail(400, { name, error: 'Use some letters or numbers.' });
		const [taken] = await db.select().from(tags).where(eq(tags.slug, slug)).limit(1);
		if (taken) return fail(400, { name, error: `"${taken.name}" already covers that.` });
		await db.batch([
			db.insert(tags).values({ id: ulid(), slug, name }),
			activityRow(db, event.locals.viewer, { action: 'tag.created', target: name })
		]);
		return { saved: `Added ${name}.` };
	},

	rename: async (event) => {
		requireSiteAdmin(event);
		const db = event.locals.db;
		const form = await event.request.formData();
		const id = field(form, 'id', 40);
		const name = field(form, 'name', 100).trim();
		if (!name || name.length > 40) return fail(400, { error: 'Use 1 to 40 characters.' });
		const slug = tagSlug(name);
		const [taken] = await db.select().from(tags).where(eq(tags.slug, slug)).limit(1);
		if (taken && taken.id !== id)
			return fail(400, { error: `"${taken.name}" already covers that.` });
		await db.batch([
			db.update(tags).set({ name, slug }).where(eq(tags.id, id)),
			activityRow(db, event.locals.viewer, { action: 'tag.renamed', target: name })
		]);
		return { saved: 'Renamed.' };
	},

	remove: async (event) => {
		requireSiteAdmin(event);
		const db = event.locals.db;
		const id = field(await event.request.formData(), 'id', 40);
		const [tag] = await db.select().from(tags).where(eq(tags.id, id)).limit(1);
		if (!tag) return fail(404, { error: 'That tag is gone.' });
		await db.batch([
			db.delete(problemTags).where(eq(problemTags.tagId, id)),
			db.delete(tags).where(eq(tags.id, id)),
			activityRow(db, event.locals.viewer, { action: 'tag.deleted', target: tag.name })
		]);
		return { saved: `Deleted ${tag.name}.` };
	}
};
