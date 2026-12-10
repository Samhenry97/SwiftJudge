import { env } from 'cloudflare:workers';
import { fail, redirect } from '@sveltejs/kit';
import { eq, or } from 'drizzle-orm';
import { accounts } from '#lib/server/db/schema.ts';
import { afterSignIn, normalizeEmail } from '#lib/server/accounts.ts';
import { field } from '#lib/server/forms.ts';
import { allowed, clientIp } from '#lib/server/limits.ts';
import { providerConfigured, safeNext } from '#lib/server/oauth.ts';
import { dummyHash, verifyPassword } from '#lib/server/password.ts';
import { endSession, startSession } from '#lib/server/session.ts';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = ({ locals, url }) => {
	const next = safeNext(url.searchParams.get('next'));
	if (locals.viewer?.kind === 'account') redirect(303, next);
	return {
		next,
		google: providerConfigured('google'),
		github: providerConfigured('github')
	};
};

export const actions: Actions = {
	default: async (event) => {
		const { request, locals, cookies } = event;
		const form = await request.formData();
		const login = normalizeEmail(field(form, 'login', 254));
		const password = field(form, 'password', 200);
		const next = safeNext(field(form, 'next'));
		if (!login || !password)
			return fail(400, { login, message: 'Enter your username or email and your password.' });

		if (
			!(await allowed(env.SIGNIN_IP_LIMIT, clientIp(event))) ||
			!(await allowed(env.SIGNIN_USER_LIMIT, `account:${login}`))
		) {
			return fail(429, { login, message: 'Too many tries. Wait a minute and try again.' });
		}

		const [account] = await locals.db
			.select()
			.from(accounts)
			.where(or(eq(accounts.username, login), eq(accounts.email, login)))
			.limit(1);
		const ok = await verifyPassword(password, account?.passwordHash ?? (await dummyHash()));
		if (!account?.passwordHash || !ok) {
			return fail(400, { login, message: 'Wrong username or password.' });
		}
		if (!account.emailVerifiedAt) {
			return fail(400, {
				login,
				unconfirmed: account.email,
				message: `Confirm your email first. We sent a link to ${account.email}.`
			});
		}

		if (locals.viewer) await endSession(locals.db, cookies, locals.viewer.sessionHash);
		await startSession(
			locals.db,
			cookies,
			{ accountId: account.id },
			request.headers.get('user-agent')
		);
		await afterSignIn(locals.db, account.id);
		redirect(303, next);
	}
};
