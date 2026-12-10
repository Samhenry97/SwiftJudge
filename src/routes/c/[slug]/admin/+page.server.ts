import { fail } from '@sveltejs/kit';
import { and, count, eq, inArray, isNull } from 'drizzle-orm';
import { contestLogins, contestStaff, contests, sessions } from '#lib/server/db/schema.ts';
import { loadContest } from '#lib/server/auth.ts';
import { activityRow } from '#lib/server/activity.ts';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ parent, locals }) => {
	const { contest } = await parent();
	const [[logins], [staff]] = await Promise.all([
		locals.db
			.select({ n: count() })
			.from(contestLogins)
			.where(and(eq(contestLogins.contestId, contest.id), isNull(contestLogins.disabledAt))),
		locals.db
			.select({ n: count() })
			.from(contestStaff)
			.where(eq(contestStaff.contestId, contest.id))
	]);
	return { logins: logins.n, staff: staff.n, canClose: locals.viewer?.kind === 'account' };
};

export const actions: Actions = {
	setState: async (event) => {
		const { contest } = await loadContest(event, event.params.slug, 'manage');
		// A contest login closing its own contest would lock itself out with no way back in.
		if (event.locals.viewer?.kind !== 'account') {
			return fail(403, { message: 'Ask a site admin or a staff member with a site account.' });
		}
		const close = (await event.request.formData()).get('close') === 'true';
		if (close === (contest.state === 'closed')) return fail(400, { message: 'Nothing to change.' });
		const db = event.locals.db;
		const entry = activityRow(db, event.locals.viewer, {
			contestId: contest.id,
			action: close ? 'contest.closed' : 'contest.reopened',
			target: contest.name
		});
		const setState = db
			.update(contests)
			.set({ state: close ? 'closed' : 'setup' })
			.where(eq(contests.id, contest.id));
		if (close) {
			// Closing ends every contest login session, so reopening doesn't bring them back.
			const loginIds = db
				.select({ id: contestLogins.id })
				.from(contestLogins)
				.where(eq(contestLogins.contestId, contest.id));
			await db.batch([
				setState,
				db.delete(sessions).where(inArray(sessions.contestLoginId, loginIds)),
				entry
			]);
		} else {
			await db.batch([setState, entry]);
		}
		return {};
	}
};
