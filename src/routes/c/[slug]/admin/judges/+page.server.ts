import { env } from 'cloudflare:workers';
import { fail } from '@sveltejs/kit';
import { loadContest } from '#lib/server/auth.ts';
import { logActivity } from '#lib/server/activity.ts';
import { field } from '#lib/server/forms.ts';
import { contestJudges, stopJudge } from '#lib/server/judging/fleet-pages.ts';
import { parseSlotName } from '#lib/server/judging/rules.ts';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async (event) => {
	const { contest } = await loadContest(event, event.params.slug, 'manage');
	return { fleet: await contestJudges(env, contest.id), now: Date.now() };
};

export const actions: Actions = {
	stop: async (event) => {
		const { contest } = await loadContest(event, event.params.slug, 'manage');
		const slot = field(await event.request.formData(), 'slot', 80);
		// Contest admins can only stop their own contest's judges.
		if (parseSlotName(slot)?.room !== contest.id) return fail(400, { stopError: 'No such judge.' });
		await stopJudge(env, slot, 'stopped by a contest admin');
		await logActivity(event.locals.db, event.locals.viewer, {
			contestId: contest.id,
			action: 'judges.stopped',
			target: slot
		});
		return {};
	}
};
