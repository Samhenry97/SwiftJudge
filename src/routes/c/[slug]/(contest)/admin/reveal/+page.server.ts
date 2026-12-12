import { fail } from '@sveltejs/kit';
import { env } from 'cloudflare:workers';
import { loadContest } from '#lib/server/auth.ts';
import { activityRow } from '#lib/server/activity.ts';
import { clockOf } from '#lib/server/clock.ts';
import { field } from '#lib/server/forms.ts';
import { roomStub } from '#lib/server/judging/stubs.ts';
import { liveStart } from '#lib/server/live-views.ts';
import { clockState } from '#lib/clock.ts';
import type { Actions, PageServerLoad } from './$types';

/** The reveal (PLAN.md section 9.2): the public board, shown one hidden result at a time. */
export const load: PageServerLoad = async (event) => {
	const { contest } = await loadContest(event, event.params.slug, 'manage');
	const clock = clockState(await clockOf(event.locals.db, contest), Date.now());
	const live = await liveStart(env, contest.id, { kind: 'staff' });
	return {
		over: clock.phase === 'over',
		hasFreeze: contest.freezeAtMs !== null && contest.startsAt !== null,
		unfrozen: contest.unfrozenAt !== null,
		revealing: contest.reveal !== null,
		...live
	};
};

export const actions: Actions = {
	step: async (event) => {
		const { contest } = await loadContest(event, event.params.slug, 'manage');
		const step = field(await event.request.formData(), 'step', 10);
		if (step !== 'start' && step !== 'next' && step !== 'stop') {
			return fail(400, { error: 'Pick a step.' });
		}
		if (step === 'start') {
			const clock = clockState(await clockOf(event.locals.db, contest), Date.now());
			if (clock.phase !== 'over')
				return fail(400, { error: 'Start the reveal once the contest is over.' });
		}
		const r = await roomStub(env, contest.id).reveal(contest.id, step);
		if (!r.ok) return fail(400, { error: r.error });
		if (step !== 'next' || r.done) {
			const db = event.locals.db;
			await activityRow(db, event.locals.viewer, {
				contestId: contest.id,
				action: r.done ? 'board.unfrozen' : step === 'start' ? 'reveal.started' : 'reveal.stopped'
			});
		}
		return { left: r.left, done: r.done };
	}
};
