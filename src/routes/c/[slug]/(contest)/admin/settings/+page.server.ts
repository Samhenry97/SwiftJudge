import { fail } from '@sveltejs/kit';
import { eq } from 'drizzle-orm';
import { contests } from '#lib/server/db/schema.ts';
import { loadContest } from '#lib/server/auth.ts';
import { listLanguages } from '#lib/server/languages.ts';
import { contestSettingsFromForm } from '#lib/server/settings-form.ts';
import { activityRow } from '#lib/server/activity.ts';
import { SYSTEM_DEFAULTS, parseContestSettings } from '#lib/settings.ts';
import { env } from 'cloudflare:workers';
import { boardChanged } from '#lib/server/live-views.ts';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async (event) => {
	const { contest } = await loadContest(event, event.params.slug, 'manage');
	const langs = await listLanguages(event.locals.db);
	return {
		own: parseContestSettings(contest.settings).value,
		inherited: SYSTEM_DEFAULTS,
		languages: langs.map((l) => ({ id: l.id, name: l.name, enabled: l.enabled }))
	};
};

export const actions: Actions = {
	default: async (event) => {
		const { contest } = await loadContest(event, event.params.slug, 'manage');
		const db = event.locals.db;
		const langs = await listLanguages(db);
		const { value, errors } = contestSettingsFromForm(
			await event.request.formData(),
			langs.filter((l) => l.enabled).map((l) => l.id)
		);
		if (errors.length) return fail(400, { errors });
		// Keep keys this page doesn't edit, like ones later steps add.
		const raw = (contest.settings ?? {}) as Record<string, unknown>;
		const kept = Object.fromEntries(Object.entries(raw).filter(([k]) => !(k in SYSTEM_DEFAULTS)));
		const before = parseContestSettings(raw).value;
		const changed = Object.keys({ ...before, ...value }).filter(
			(k) =>
				JSON.stringify(before[k as keyof typeof before]) !==
				JSON.stringify(value[k as keyof typeof value])
		);
		if (!changed.length) return { saved: 'Nothing changed.' };
		await db.batch([
			db
				.update(contests)
				.set({ settings: { ...kept, ...value } })
				.where(eq(contests.id, contest.id)),
			activityRow(db, event.locals.viewer, {
				contestId: contest.id,
				action: 'contest.settings_changed',
				target: changed.join(', ')
			})
		]);
		await boardChanged(env, contest.id);
		return { saved: 'Saved.' };
	}
};
