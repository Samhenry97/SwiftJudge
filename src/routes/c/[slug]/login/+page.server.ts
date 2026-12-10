import { env } from 'cloudflare:workers';
import { error, fail, redirect } from '@sveltejs/kit';
import { and, eq } from 'drizzle-orm';
import { contestLogins, contests } from '#lib/server/db/schema.ts';
import { logActivity } from '#lib/server/activity.ts';
import { field } from '#lib/server/forms.ts';
import { allowed, clientIp } from '#lib/server/limits.ts';
import { dummyHash, verifyPassword } from '#lib/server/password.ts';
import { endSession, startSession, type LoginViewer } from '#lib/server/session.ts';
import type { Actions, PageServerLoad } from './$types';

async function findContest(db: App.Locals['db'], slug: string) {
	const [c] = await db
		.select({ id: contests.id, slug: contests.slug, name: contests.name, state: contests.state })
		.from(contests)
		.where(eq(contests.slug, slug))
		.limit(1);
	if (!c) error(404, 'No contest here.');
	return c;
}

/** The login as the actor for its own sign-in entry. */
const asViewer = (
	login: typeof contestLogins.$inferSelect,
	contest: { id: string; slug: string; name: string }
): LoginViewer => ({
	kind: 'login',
	sessionHash: '',
	login: { id: login.id, contestId: login.contestId, role: login.role, username: login.username },
	contest: { ...contest, visibility: 'private' }
});

export const load: PageServerLoad = async ({ locals, params }) => {
	const contest = await findContest(locals.db, params.slug);
	const v = locals.viewer;
	if (v?.kind === 'login' && v.contest.id === contest.id) redirect(303, `/c/${contest.slug}`);
	return { contest: { name: contest.name, closed: contest.state === 'closed' } };
};

export const actions: Actions = {
	default: async (event) => {
		const { locals, params, request, cookies } = event;
		const db = locals.db;
		const contest = await findContest(db, params.slug);
		if (contest.state === 'closed')
			return fail(400, { username: '', message: 'This contest is closed.' });

		const form = await request.formData();
		const username = field(form, 'username', 64).trim().toLowerCase();
		const password = field(form, 'password', 200).trim().toLowerCase();
		if (!username || !password)
			return fail(400, { username, message: 'Enter your username and password.' });

		if (
			!(await allowed(env.SIGNIN_IP_LIMIT, clientIp(event))) ||
			!(await allowed(env.SIGNIN_USER_LIMIT, `login:${contest.id}:${username}`))
		) {
			return fail(429, { username, message: 'Too many tries. Wait a minute and try again.' });
		}

		const [login] = await db
			.select()
			.from(contestLogins)
			.where(and(eq(contestLogins.contestId, contest.id), eq(contestLogins.username, username)))
			.limit(1);
		const ok = await verifyPassword(password, login?.passwordHash ?? (await dummyHash()));
		if (!login || !ok || login.disabledAt) {
			return fail(400, { username, message: 'Wrong username or password.' });
		}

		if (locals.viewer) await endSession(db, cookies, locals.viewer.sessionHash);
		await startSession(
			db,
			cookies,
			{ contestLoginId: login.id },
			request.headers.get('user-agent')
		);
		await logActivity(db, asViewer(login, contest), {
			contestId: contest.id,
			action: 'login.signed_in',
			target: login.username
		});
		redirect(303, `/c/${contest.slug}`);
	}
};
