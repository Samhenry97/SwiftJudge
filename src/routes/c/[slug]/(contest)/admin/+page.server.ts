import { fail, redirect } from '@sveltejs/kit';
import { and, count, eq, inArray, isNull } from 'drizzle-orm';
import { contestLogins, contestStaff, contests, sessions } from '#lib/server/db/schema.ts';
import { loadContest } from '#lib/server/auth.ts';
import { activityRow } from '#lib/server/activity.ts';
import { clockOf } from '#lib/server/clock.ts';
import { contestFields, copyWouldLeak, duplicateContest } from '#lib/server/contests.ts';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ parent, locals }) => {
	const { contest, siteAdmin } = await parent();
	const [[logins], [staff], leak] = await Promise.all([
		locals.db
			.select({ n: count() })
			.from(contestLogins)
			.where(and(eq(contestLogins.contestId, contest.id), isNull(contestLogins.disabledAt))),
		locals.db
			.select({ n: count() })
			.from(contestStaff)
			.where(eq(contestStaff.contestId, contest.id)),
		siteAdmin ? openCopyLeaks(locals.db, contest.id) : true
	]);
	return {
		logins: logins.n,
		staff: staff.n,
		canClose: locals.viewer?.kind === 'account',
		canCopy: siteAdmin,
		canCopyOpen: !leak
	};
};

async function openCopyLeaks(db: App.Locals['db'], id: string) {
	const [c] = await db.select().from(contests).where(eq(contests.id, id)).limit(1);
	return copyWouldLeak(c, await clockOf(db, c), Date.now());
}

export const actions: Actions = {
	duplicate: async (event) => {
		const { contest, access } = await loadContest(event, event.params.slug, 'manage');
		const viewer = event.locals.viewer;
		if (!access.siteAdmin || viewer?.kind !== 'account') {
			return fail(403, { copyError: 'Only site admins can copy a contest.' });
		}
		const db = event.locals.db;
		const { values, error } = await contestFields(db, await event.request.formData());
		if (error) return fail(400, { ...values, copyError: error });
		if (
			values.visibility === 'open' &&
			copyWouldLeak(contest, await clockOf(db, contest), Date.now())
		) {
			return fail(400, {
				...values,
				copyError:
					'An open copy would show the problems before this contest ends. Make it private, or wait until the end.'
			});
		}
		await duplicateContest(db, viewer, contest, values);
		redirect(303, `/c/${values.slug}/admin`);
	},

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
