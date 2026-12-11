import { env } from 'cloudflare:workers';
import { fail, redirect } from '@sveltejs/kit';
import { eq } from 'drizzle-orm';
import { accounts } from '#lib/server/db/schema.ts';
import { isEmail, normalizeEmail } from '#lib/server/accounts.ts';
import { sendConfirmEmail } from '#lib/server/email.ts';
import { field } from '#lib/server/forms.ts';
import { ulid } from '#lib/server/ids.ts';
import { allowed, clientIp } from '#lib/server/limits.ts';
import { providerConfigured } from '#lib/server/oauth.ts';
import { hashPassword, passwordProblem } from '#lib/server/password.ts';
import { usernameProblem } from '#lib/usernames.ts';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = ({ locals }) => {
	if (locals.viewer?.kind === 'account') redirect(303, '/account');
	return { google: providerConfigured('google'), github: providerConfigured('github') };
};

export const actions: Actions = {
	create: async (event) => {
		const { request, locals, url } = event;
		const form = await request.formData();
		const email = normalizeEmail(field(form, 'email', 254));
		const username = field(form, 'username', 64).trim().toLowerCase();
		const password = field(form, 'password', 200);
		const values = { email, username };

		if (!isEmail(email)) return fail(400, { ...values, message: 'Enter a valid email address.' });
		const nameProblem = usernameProblem(username);
		if (nameProblem) return fail(400, { ...values, message: nameProblem });
		const pwProblem = passwordProblem(password, username, email);
		if (pwProblem) return fail(400, { ...values, message: pwProblem });

		// Limited before the lookup, so nobody can test which emails have accounts at speed.
		if (!(await allowed(env.EMAIL_LIMIT, clientIp(event)))) {
			return fail(429, {
				...values,
				message: 'Too many sign-ups from here. Wait a minute and try again.'
			});
		}

		const db = locals.db;
		const [byEmail] = await db
			.select({ id: accounts.id })
			.from(accounts)
			.where(eq(accounts.email, email))
			.limit(1);
		if (byEmail) {
			return fail(400, {
				...values,
				message: 'An account already uses that email. Sign in, or reset your password.'
			});
		}
		const [byName] = await db
			.select({ id: accounts.id })
			.from(accounts)
			.where(eq(accounts.username, username))
			.limit(1);
		if (byName) return fail(400, { ...values, message: 'That username is taken.' });

		const id = ulid();
		await db.insert(accounts).values({
			id,
			username,
			displayName: username,
			email,
			passwordHash: await hashPassword(password)
		});
		const sent = await sendConfirmEmail(db, url.origin, id, email);
		return { sent: email, sendFailed: !sent };
	},

	/** Send the confirmation link again. Says the same thing whether or not the account exists. */
	resend: async (event) => {
		const { request, locals, url } = event;
		const email = normalizeEmail(field(await request.formData(), 'email', 254));
		if (!isEmail(email)) return fail(400, { message: 'Enter a valid email address.' });
		if (!(await allowed(env.EMAIL_LIMIT, clientIp(event)))) {
			return fail(429, { message: 'Too many emails from here. Wait a minute and try again.' });
		}
		const [account] = await locals.db
			.select()
			.from(accounts)
			.where(eq(accounts.email, email))
			.limit(1);
		if (account && !account.emailVerifiedAt)
			await sendConfirmEmail(locals.db, url.origin, account.id, email);
		return { sent: email, sendFailed: false };
	}
};
