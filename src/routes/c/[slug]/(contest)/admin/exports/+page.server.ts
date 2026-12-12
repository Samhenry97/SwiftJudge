import { fail } from '@sveltejs/kit';
import { env } from 'cloudflare:workers';
import { asc, eq } from 'drizzle-orm';
import { loadContest } from '#lib/server/auth.ts';
import { activityRow } from '#lib/server/activity.ts';
import { divisions } from '#lib/server/db/schema.ts';
import { listArchives, writeArchive } from '#lib/server/exports.ts';
import { clockOf } from '#lib/server/clock.ts';
import { clockState } from '#lib/clock.ts';
import { resolveSettings, SYSTEM_DEFAULTS } from '#lib/settings.ts';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async (event) => {
	const { contest } = await loadContest(event, event.params.slug, 'manage');
	const db = event.locals.db;
	const [divs, archives, clock] = await Promise.all([
		db
			.select({ id: divisions.id, name: divisions.name })
			.from(divisions)
			.where(eq(divisions.contestId, contest.id))
			.orderBy(asc(divisions.name)),
		listArchives(env.FILES, contest.id),
		clockOf(db, contest)
	]);
	return {
		divisions: divs,
		archives,
		over: clockState(clock, Date.now()).phase === 'over',
		maskNames: resolveSettings(SYSTEM_DEFAULTS, contest.settings, null).maskNames
	};
};

export const actions: Actions = {
	archive: async (event) => {
		const { contest } = await loadContest(event, event.params.slug, 'manage');
		try {
			const r = await writeArchive(event.locals.db, env, contest);
			await activityRow(event.locals.db, event.locals.viewer, {
				contestId: contest.id,
				action: 'contest.archived',
				details: { archive: r.id, bytes: r.size }
			});
			return {
				done: r.skippedSources
					? `Saved. ${r.skippedSources} sources didn't fit and were left out.`
					: 'Saved.'
			};
		} catch (e) {
			console.error('archive failed', contest.id, e);
			return fail(500, { error: "The archive couldn't be saved. Try again." });
		}
	}
};
