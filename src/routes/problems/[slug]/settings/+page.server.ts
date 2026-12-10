import { fail } from '@sveltejs/kit';
import { and, eq } from 'drizzle-orm';
import { problemVersions } from '#lib/server/db/schema.ts';
import { getVersion, loadProblem, writableVersion } from '#lib/server/problems.ts';
import { problemSettingsFromForm } from '#lib/server/settings-form.ts';
import { SYSTEM_DEFAULTS, parseProblemSettings } from '#lib/settings.ts';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async (event) => {
	const db = event.locals.db;
	const { problem } = await loadProblem(db, event.locals.viewer, event.params.slug);
	const v = (await getVersion(db, problem.id, problem.currentVersion))!;
	return { own: parseProblemSettings(v.settings).value, inherited: SYSTEM_DEFAULTS };
};

export const actions: Actions = {
	default: async (event) => {
		const db = event.locals.db;
		const viewer = event.locals.viewer!;
		const { problem } = await loadProblem(db, viewer, event.params.slug);
		const { value, errors } = problemSettingsFromForm(await event.request.formData());
		if (errors.length) return fail(400, { errors });
		const before = (await getVersion(db, problem.id, problem.currentVersion))!;
		if (JSON.stringify(parseProblemSettings(before.settings).value) === JSON.stringify(value))
			return { saved: 'Nothing changed.' };
		const { version, created } = await writableVersion(db, viewer, problem);
		await db
			.update(problemVersions)
			.set({ settings: value, updatedAt: Date.now() })
			.where(and(eq(problemVersions.problemId, problem.id), eq(problemVersions.version, version)));
		return { saved: created ? `Saved as version ${version}.` : 'Saved.' };
	}
};
