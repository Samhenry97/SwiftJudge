import { env } from 'cloudflare:workers';
import { fail } from '@sveltejs/kit';
import { requireSiteAdmin } from '#lib/server/auth.ts';
import { logActivity } from '#lib/server/activity.ts';
import { field } from '#lib/server/forms.ts';
import { siteJudges, stopJudge } from '#lib/server/judging/fleet-pages.ts';
import { MAX_PRACTICE_POOL, PRACTICE_ROOM, parseSlotName } from '#lib/server/judging/rules.ts';
import { fleetStub, maxJudges, roomStub } from '#lib/server/judging/stubs.ts';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async (event) => {
	requireSiteAdmin(event);
	return {
		fleet: await siteJudges(env, event.locals.db),
		now: Date.now(),
		maxPractice: MAX_PRACTICE_POOL
	};
};

/** A whole number from min to max, or null. */
function wholeIn(form: FormData, key: string, min: number, max: number) {
	const raw = field(form, key, 10).trim();
	const n = Number(raw);
	return raw && Number.isInteger(n) && n >= min && n <= max ? n : null;
}

export const actions: Actions = {
	limits: async (event) => {
		const v = requireSiteAdmin(event);
		const form = await event.request.formData();
		const ceiling = maxJudges(env);
		const cap = wholeIn(form, 'cap', 0, ceiling);
		const box = wholeIn(form, 'practiceBox', 0, MAX_PRACTICE_POOL);
		const warm = wholeIn(form, 'practiceWarm', 0, MAX_PRACTICE_POOL);
		if (cap === null) return fail(400, { limitsError: `Set the site limit from 0 to ${ceiling}.` });
		if (box === null)
			return fail(400, { limitsError: `Give practice 0 to ${MAX_PRACTICE_POOL} judges.` });
		if (warm === null || warm > box)
			return fail(400, { limitsError: `Keep 0 to ${box} practice judges warm.` });
		const config = { cap, practice: { box, warm } };
		const stopped = await fleetStub(env).setConfig(config);
		await roomStub(env, PRACTICE_ROOM)
			.changed(PRACTICE_ROOM)
			.catch((e: unknown) => console.error('practice room unreachable', e));
		await logActivity(event.locals.db, v, {
			action: 'judges.limits_changed',
			details: { ...config, stopped: stopped.length }
		});
		return {
			saved: stopped.length
				? `Saved. Stopped ${stopped.length} ${stopped.length === 1 ? 'judge' : 'judges'} to fit the new limit.`
				: 'Saved.'
		};
	},

	stop: async (event) => {
		const v = requireSiteAdmin(event);
		const slot = field(await event.request.formData(), 'slot', 80);
		const p = parseSlotName(slot);
		if (!p) return fail(400, { stopError: 'No such judge.' });
		await stopJudge(env, slot, 'stopped by a site admin');
		await logActivity(event.locals.db, v, {
			contestId: p.room === PRACTICE_ROOM ? null : p.room,
			action: 'judges.stopped',
			target: slot
		});
		return {};
	}
};
